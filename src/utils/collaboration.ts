import {
  AppUser,
  CollaboratorCursor,
  CollaboratorProfile,
  Project,
  ProjectInvite,
} from '../types';
import {
  db,
  doc,
  setDoc,
  updateDoc,
  getDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  onSnapshot,
  arrayUnion,
  arrayRemove,
} from '../firebase';
import {
  buildOwnerFirestorePayload,
  handleFirestoreError,
  normalizeProjectFromDoc,
  OperationType,
} from './storage';

const CURSOR_COLORS = [
  '#ef4444',
  '#f97316',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#eab308',
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const CURSOR_STALE_MS = 20_000;

export const getCollaboratorColor = (seed: string): string => {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return CURSOR_COLORS[hash % CURSOR_COLORS.length];
};

const hashEmailHex16 = async (email: string): Promise<string> => {
  const normalized = email.trim().toLowerCase();
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(normalized);
    const digest = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 16);
  }
  // Fallback deterministic alphanumeric hash
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
};

export const buildInviteId = async (
  projectId: string,
  recipientEmail: string
): Promise<string> => {
  const hash16 = await hashEmailHex16(recipientEmail);
  return `inv_${projectId}_${hash16}`;
};

export const ensureOwnerProjectInCloud = async (
  project: Project,
  ownerUser: AppUser
): Promise<void> => {
  const path = `projects/${project.id}`;
  const projectRef = doc(db, 'projects', project.id);
  const snap = await getDoc(projectRef);
  if (!snap.exists()) {
    await setDoc(projectRef, buildOwnerFirestorePayload(project, ownerUser));
  } else {
    const data = snap.data();
    if (data.userId !== ownerUser.uid) {
      throw new Error('프로젝트 소유자만 공동 작업자를 초대할 수 있습니다.');
    }
    const updates: Record<string, any> = {};
    if (!data.ownerEmail && ownerUser.email) {
      updates.ownerEmail = ownerUser.email;
    }
    if (!data.ownerName && ownerUser.displayName) {
      updates.ownerName = ownerUser.displayName;
    }
    if (Object.keys(updates).length > 0) {
      updates.updatedAt = Date.now();
      await updateDoc(projectRef, updates).catch((e) =>
        handleFirestoreError(e, OperationType.UPDATE, path)
      );
    }
  }
};

export const subscribeToUserProjects = (
  user: AppUser,
  onProjectsUpdate: (projects: Project[], meta: { hasPendingWrites: boolean }) => void,
  onError?: (err: Error) => void
): (() => void) => {
  const ownedMap = new Map<string, Project>();
  const sharedMap = new Map<string, Project>();
  let ownedInitialized = false;
  let sharedInitialized = false;

  const emitMerged = (hasPendingWrites: boolean) => {
    if (!ownedInitialized || !sharedInitialized) return;
    const combined = new Map<string, Project>();
    sharedMap.forEach((proj, id) => combined.set(id, proj));
    ownedMap.forEach((proj, id) => combined.set(id, proj));
    const list = Array.from(combined.values()).sort((a, b) => b.updatedAt - a.updatedAt);
    onProjectsUpdate(list, { hasPendingWrites });
  };

  const ownedQuery = query(
    collection(db, 'projects'),
    where('userId', '==', user.uid),
    limit(50)
  );
  const sharedQuery = query(
    collection(db, 'projects'),
    where('collaboratorUids', 'array-contains', user.uid),
    limit(50)
  );

  const unsubOwned = onSnapshot(
    ownedQuery,
    (snapshot) => {
      ownedMap.clear();
      snapshot.forEach((docSnap) => {
        ownedMap.set(docSnap.id, normalizeProjectFromDoc(docSnap.id, docSnap.data()));
      });
      ownedInitialized = true;
      emitMerged(snapshot.metadata.hasPendingWrites);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'projects');
      } catch (wrapped: any) {
        onError?.(wrapped);
      }
    }
  );

  const unsubShared = onSnapshot(
    sharedQuery,
    (snapshot) => {
      sharedMap.clear();
      snapshot.forEach((docSnap) => {
        sharedMap.set(docSnap.id, normalizeProjectFromDoc(docSnap.id, docSnap.data()));
      });
      sharedInitialized = true;
      emitMerged(snapshot.metadata.hasPendingWrites);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'projects');
      } catch (wrapped: any) {
        onError?.(wrapped);
      }
    }
  );

  return () => {
    unsubOwned();
    unsubShared();
  };
};

export const subscribeToIncomingInvites = (
  user: AppUser,
  onInvites: (invites: ProjectInvite[]) => void
): (() => void) => {
  if (user.provider !== 'firebase' || !user.email) {
    onInvites([]);
    return () => {};
  }

  const emailLower = user.email.trim().toLowerCase();
  const q = query(
    collection(db, 'projectInvites'),
    where('recipientEmail', '==', emailLower),
    limit(20)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: ProjectInvite[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.status === 'pending' && data.ownerUid !== user.uid) {
          list.push({
            id: docSnap.id,
            projectId: data.projectId,
            projectTitle: data.projectTitle || '게임 기획 노트',
            ownerUid: data.ownerUid,
            ownerEmail: data.ownerEmail ?? null,
            ownerName: data.ownerName ?? null,
            recipientEmail: data.recipientEmail,
            recipientUid: data.recipientUid ?? null,
            recipientName: data.recipientName ?? null,
            recipientPhotoURL: data.recipientPhotoURL ?? null,
            status: data.status,
            createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
            updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
          });
        }
      });
      list.sort((a, b) => b.createdAt - a.createdAt);
      onInvites(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'projectInvites');
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );
};

export const inviteCollaboratorByEmail = async (
  project: Project,
  ownerUser: AppUser,
  rawEmail: string
): Promise<{ email: string }> => {
  if (ownerUser.provider !== 'firebase') {
    throw new Error('구글 계정으로 로그인한 상태에서만 초대할 수 있습니다.');
  }
  if (project.userId && project.userId !== ownerUser.uid) {
    throw new Error('노트 소유자만 공동 작업자를 초대할 수 있습니다.');
  }

  const normalized = rawEmail.trim().toLowerCase();
  if (!normalized || !EMAIL_REGEX.test(normalized)) {
    throw new Error('유효한 구글 이메일 주소를 입력해 주세요.');
  }
  if (ownerUser.email && normalized === ownerUser.email.trim().toLowerCase()) {
    throw new Error('자기 자신은 공동 작업자로 초대할 수 없습니다.');
  }
  if (
    project.collaboratorProfiles?.some(
      (c) => c.email.trim().toLowerCase() === normalized
    )
  ) {
    throw new Error('이미 공동 작업자로 참여 중인 계정입니다.');
  }
  const totalCount =
    (project.collaboratorUids?.length || 0) + (project.invitedEmails?.length || 0);
  if (totalCount >= 20) {
    throw new Error('공동 작업자는 최대 20명까지 초대할 수 있습니다.');
  }

  await ensureOwnerProjectInCloud(project, ownerUser);

  const now = Date.now();
  const projectRef = doc(db, 'projects', project.id);
  try {
    await updateDoc(projectRef, {
      invitedEmails: arrayUnion(normalized),
      ownerEmail: ownerUser.email || null,
      ownerName: ownerUser.displayName || ownerUser.email?.split('@')[0] || null,
      updatedAt: now,
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `projects/${project.id}`);
  }

  const inviteId = await buildInviteId(project.id, normalized);
  const inviteRef = doc(db, 'projectInvites', inviteId);
  const invitePayload: ProjectInvite = {
    id: inviteId,
    projectId: project.id,
    projectTitle: (project.title || '새 게임 기획 노트').slice(0, 200),
    ownerUid: ownerUser.uid,
    ownerEmail: ownerUser.email || null,
    ownerName: ownerUser.displayName || ownerUser.email?.split('@')[0] || '소유자',
    recipientEmail: normalized,
    recipientUid: null,
    recipientName: null,
    recipientPhotoURL: null,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(inviteRef, invitePayload);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `projectInvites/${inviteId}`);
  }

  return { email: normalized };
};

export const cancelPendingInvite = async (
  project: Project,
  recipientEmail: string
): Promise<void> => {
  const normalized = recipientEmail.trim().toLowerCase();
  const projectRef = doc(db, 'projects', project.id);
  try {
    await updateDoc(projectRef, {
      invitedEmails: arrayRemove(normalized),
      updatedAt: Date.now(),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `projects/${project.id}`);
  }

  const inviteId = await buildInviteId(project.id, normalized);
  try {
    await deleteDoc(doc(db, 'projectInvites', inviteId));
  } catch {
    // Ignore if invite already cleaned up
  }
};

export const kickCollaborator = async (
  project: Project,
  collaborator: CollaboratorProfile
): Promise<void> => {
  const projectRef = doc(db, 'projects', project.id);
  const snap = await getDoc(projectRef);
  if (!snap.exists()) return;

  const data = snap.data();
  const existingUids: string[] = Array.isArray(data.collaboratorUids) ? data.collaboratorUids : [];
  const existingProfiles: CollaboratorProfile[] = Array.isArray(data.collaboratorProfiles)
    ? data.collaboratorProfiles
    : [];
  const existingInvited: string[] = Array.isArray(data.invitedEmails) ? data.invitedEmails : [];

  const collabEmailLower = collaborator.email.trim().toLowerCase();
  const nextUids = existingUids.filter((id) => id !== collaborator.uid);
  const nextProfiles = existingProfiles.filter((p) => p.uid !== collaborator.uid);
  const nextInvited = existingInvited.filter((e) => e.toLowerCase() !== collabEmailLower);

  try {
    await updateDoc(projectRef, {
      collaboratorUids: nextUids,
      collaboratorProfiles: nextProfiles,
      invitedEmails: nextInvited,
      updatedAt: Date.now(),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `projects/${project.id}`);
  }

  try {
    await deleteDoc(doc(db, 'projects', project.id, 'cursors', collaborator.uid));
  } catch {
    // Ignore missing cursor doc
  }

  try {
    const inviteId = await buildInviteId(project.id, collabEmailLower);
    await deleteDoc(doc(db, 'projectInvites', inviteId));
  } catch {
    // Ignore missing invite doc
  }
};

export const acceptProjectInvite = async (
  invite: ProjectInvite,
  user: AppUser
): Promise<void> => {
  if (user.provider !== 'firebase' || !user.email) {
    throw new Error('구글 계정으로 로그인한 상태에서만 수락할 수 있습니다.');
  }

  const myEmailLower = user.email.trim().toLowerCase();
  const projectRef = doc(db, 'projects', invite.projectId);
  const snap = await getDoc(projectRef);

  if (!snap.exists()) {
    try {
      await deleteDoc(doc(db, 'projectInvites', invite.id));
    } catch {}
    throw new Error('초대된 노트가 삭제되었거나 존재하지 않습니다.');
  }

  const data = snap.data();
  const existingInvited: string[] = Array.isArray(data.invitedEmails) ? data.invitedEmails : [];
  const existingUids: string[] = Array.isArray(data.collaboratorUids) ? data.collaboratorUids : [];
  const existingProfiles: CollaboratorProfile[] = Array.isArray(data.collaboratorProfiles)
    ? data.collaboratorProfiles
    : [];

  const profile: CollaboratorProfile = {
    uid: user.uid,
    email: myEmailLower,
    displayName: (user.displayName || myEmailLower.split('@')[0] || '공동 작업자').slice(0, 120),
    photoURL: user.photoURL || null,
    joinedAt: Date.now(),
  };

  if (existingInvited.includes(myEmailLower)) {
    const nextUids = Array.from(new Set([...existingUids, user.uid]));
    const nextProfiles = [
      ...existingProfiles.filter((p) => p.uid !== user.uid),
      profile,
    ];
    const nextInvited = existingInvited.filter((e) => e.toLowerCase() !== myEmailLower);

    try {
      await updateDoc(projectRef, {
        collaboratorUids: nextUids,
        collaboratorProfiles: nextProfiles,
        invitedEmails: nextInvited,
        updatedAt: Date.now(),
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `projects/${invite.projectId}`);
    }
  } else if (!existingUids.includes(user.uid)) {
    try {
      await deleteDoc(doc(db, 'projectInvites', invite.id));
    } catch {}
    throw new Error('초대가 소유자에 의해 취소되었습니다.');
  }

  try {
    await updateDoc(doc(db, 'projectInvites', invite.id), {
      status: 'accepted',
      recipientUid: user.uid,
      recipientName: profile.displayName,
      recipientPhotoURL: profile.photoURL,
      updatedAt: Date.now(),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `projectInvites/${invite.id}`);
  }
};

export const declineProjectInvite = async (
  invite: ProjectInvite,
  user: AppUser
): Promise<void> => {
  try {
    await updateDoc(doc(db, 'projectInvites', invite.id), {
      status: 'declined',
      recipientUid: user.uid,
      recipientName: user.displayName || null,
      recipientPhotoURL: user.photoURL || null,
      updatedAt: Date.now(),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `projectInvites/${invite.id}`);
  }
};

export const leaveSharedProject = async (
  project: Project,
  user: AppUser
): Promise<void> => {
  const projectRef = doc(db, 'projects', project.id);
  const snap = await getDoc(projectRef);
  if (!snap.exists()) return;

  const data = snap.data();
  const existingUids: string[] = Array.isArray(data.collaboratorUids) ? data.collaboratorUids : [];
  const existingProfiles: CollaboratorProfile[] = Array.isArray(data.collaboratorProfiles)
    ? data.collaboratorProfiles
    : [];

  const nextUids = existingUids.filter((id) => id !== user.uid);
  const nextProfiles = existingProfiles.filter((p) => p.uid !== user.uid);

  try {
    await updateDoc(projectRef, {
      collaboratorUids: nextUids,
      collaboratorProfiles: nextProfiles,
      updatedAt: Date.now(),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, `projects/${project.id}`);
  }

  try {
    await deleteDoc(doc(db, 'projects', project.id, 'cursors', user.uid));
  } catch {
    // Ignore missing cursor doc
  }
};

export const subscribeToProjectCursors = (
  projectId: string,
  myUid: string,
  onCursors: (cursors: CollaboratorCursor[]) => void
): (() => void) => {
  const CURSOR_LIVE_MS = 60_000;
  const INITIAL_MAX_AGE_MS = 5 * 60_000;
  const latestMap = new Map<string, { cursor: CollaboratorCursor; seenAt: number }>();
  let isInitialSnapshot = true;

  const emitActive = () => {
    const now = Date.now();
    const active: CollaboratorCursor[] = [];
    latestMap.forEach((entry) => {
      if (entry.cursor.uid !== myUid && now - entry.seenAt <= CURSOR_LIVE_MS) {
        active.push(entry.cursor);
      }
    });
    onCursors(active);
  };

  const cursorsQuery = query(
    collection(db, 'projects', projectId, 'cursors'),
    limit(25)
  );

  const unsub = onSnapshot(
    cursorsQuery,
    (snapshot) => {
      const now = Date.now();

      if (isInitialSnapshot) {
        isInitialSnapshot = false;
        latestMap.clear();
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          const uid = d.uid || docSnap.id;
          if (uid === myUid) return;
          if (typeof d.x === 'number' && typeof d.y === 'number') {
            const rawUpdatedAt = typeof d.updatedAt === 'number' ? d.updatedAt : now;
            if (Math.abs(now - rawUpdatedAt) <= INITIAL_MAX_AGE_MS) {
              latestMap.set(docSnap.id, {
                cursor: {
                  uid,
                  displayName: d.displayName || '공동 작업자',
                  email: d.email || '',
                  photoURL: d.photoURL ?? null,
                  x: d.x,
                  y: d.y,
                  color: d.color || getCollaboratorColor(uid),
                  updatedAt: rawUpdatedAt,
                },
                seenAt: now,
              });
            }
          }
        });
      } else {
        snapshot.docChanges().forEach((change) => {
          const docSnap = change.doc;
          if (change.type === 'removed') {
            latestMap.delete(docSnap.id);
            return;
          }
          const d = docSnap.data();
          const uid = d.uid || docSnap.id;
          if (uid === myUid) return;
          if (typeof d.x === 'number' && typeof d.y === 'number') {
            latestMap.set(docSnap.id, {
              cursor: {
                uid,
                displayName: d.displayName || '공동 작업자',
                email: d.email || '',
                photoURL: d.photoURL ?? null,
                x: d.x,
                y: d.y,
                color: d.color || getCollaboratorColor(uid),
                updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : now,
              },
              seenAt: now,
            });
          }
        });
      }

      emitActive();
    },
    () => {
      // Permission denied can briefly occur if user was kicked from the project
      latestMap.clear();
      onCursors([]);
    }
  );

  const pruneInterval = window.setInterval(emitActive, 5000);

  return () => {
    unsub();
    window.clearInterval(pruneInterval);
  };
};

export const publishCursorPosition = async (
  projectId: string,
  user: AppUser,
  x: number,
  y: number
): Promise<void> => {
  if (user.provider !== 'firebase' || !user.email) return;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;

  const cursorRef = doc(db, 'projects', projectId, 'cursors', user.uid);
  const rawName = (user.displayName || user.email.split('@')[0] || '공동 작업자').trim();
  const displayName = (rawName || '공동 작업자').slice(0, 120);

  try {
    await setDoc(cursorRef, {
      uid: user.uid,
      displayName,
      email: user.email.trim().toLowerCase().slice(0, 254),
      photoURL: user.photoURL ? user.photoURL.slice(0, 1024) : null,
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      color: getCollaboratorColor(user.uid),
      updatedAt: Date.now(),
    });
  } catch {
    // Ignore transient cursor write errors (e.g., kicked mid-move)
  }
};

export const clearCursorPosition = async (
  projectId: string,
  uid: string
): Promise<void> => {
  try {
    await deleteDoc(doc(db, 'projects', projectId, 'cursors', uid));
  } catch {
    // Ignore if already deleted or access removed
  }
};
