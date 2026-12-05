import { AppUser, Project } from '../types';
import {
  auth,
  db,
  doc,
  setDoc,
  updateDoc,
  getDoc,
  getDocs,
  deleteDoc,
  collection,
  query,
  where,
  limit,
} from '../firebase';
import { fetchServerProjects, saveServerProject, deleteServerProject } from './serverAuth';

const LOCAL_STORAGE_KEY = 'game_planning_notes_projects';
const knownCloudProjectIds = new Set<string>();

export const markCloudProjectKnown = (projectId: string) => {
  if (projectId) knownCloudProjectIds.add(projectId);
};

export const unmarkCloudProjectKnown = (projectId: string) => {
  if (projectId) knownCloudProjectIds.delete(projectId);
};

export const isKnownCloudProject = (projectId: string) =>
  Boolean(projectId && knownCloudProjectIds.has(projectId));

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export const normalizeProjectFromDoc = (id: string, data: Record<string, any>): Project => {
  markCloudProjectKnown(id);
  return {
    id,
    userId: data.userId,
    ownerEmail: data.ownerEmail ?? null,
    ownerName: data.ownerName ?? null,
    title: data.title || '제목 없음',
    elements: Array.isArray(data.elements) ? data.elements : [],
    connections: Array.isArray(data.connections) ? data.connections : [],
    camera: data.camera || { x: 0, y: 0, zoom: 1 },
    invitedEmails: Array.isArray(data.invitedEmails) ? data.invitedEmails : [],
    collaboratorUids: Array.isArray(data.collaboratorUids) ? data.collaboratorUids : [],
    collaboratorProfiles: Array.isArray(data.collaboratorProfiles) ? data.collaboratorProfiles : [],
    createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
  };
};

export const buildOwnerFirestorePayload = (project: Project, user: AppUser) => {
  const now = Date.now();
  const safeTitle = (project.title && project.title.trim() ? project.title : '제목 없음').slice(0, 200);
  const rawEmail = project.ownerEmail ?? user.email ?? null;
  const rawName = project.ownerName ?? user.displayName ?? null;
  return {
    id: project.id,
    userId: user.uid,
    ownerEmail: typeof rawEmail === 'string' ? rawEmail.slice(0, 254) : null,
    ownerName: typeof rawName === 'string' ? rawName.slice(0, 120) : null,
    title: safeTitle,
    elements: (project.elements || []).slice(0, 5000),
    connections: (project.connections || []).slice(0, 2000),
    camera: project.camera || { x: 0, y: 0, zoom: 1 },
    invitedEmails: (project.invitedEmails || []).slice(0, 20),
    collaboratorUids: (project.collaboratorUids || []).slice(0, 20),
    collaboratorProfiles: (project.collaboratorProfiles || []).slice(0, 20),
    createdAt: typeof project.createdAt === 'number' ? project.createdAt : now,
    updatedAt: typeof project.updatedAt === 'number' ? project.updatedAt : now,
  };
};

export const createNewProject = (userId?: string, title?: string): Project => {
  const now = Date.now();
  return {
    id: 'proj_' + Math.random().toString(36).substring(2, 9) + '_' + now,
    userId: userId || undefined,
    title: title || '새 게임 기획 노트',
    elements: [
      {
        id: 'welcome_text_1',
        type: 'text',
        x: 100,
        y: 80,
        text: '🎮 새로운 게임 기획을 시작하세요!\n- 하단 툴바에서 [펜] 또는 [텍스트]를 선택하여 아이디어를 자유롭게 그리거나 메모를 작성해보세요.\n- [텍스트 연결] 툴을 누른 뒤 텍스트 2개를 차례로 클릭하면 선으로 서로 연결됩니다.\n- [이동] 툴 선택 시 캔버스를 무한대로 이동 및 확대/축소할 수 있습니다.',
        fontSize: 16,
        color: '#1f2937',
        bgColor: '#fef08a',
        width: 480,
      },
    ],
    connections: [],
    camera: { x: 0, y: 0, zoom: 1 },
    invitedEmails: [],
    collaboratorUids: [],
    collaboratorProfiles: [],
    createdAt: now,
    updatedAt: now,
  };
};

// Local storage handlers (guest or per-user offline/cold-start backup)
const getLocalKey = (userId?: string) =>
  userId ? `${LOCAL_STORAGE_KEY}_${userId}` : LOCAL_STORAGE_KEY;

export const getLocalProjects = (userId?: string): Project[] => {
  try {
    const raw = localStorage.getItem(getLocalKey(userId));
    if (!raw) return [];
    return JSON.parse(raw);
  } catch (e) {
    console.error('Failed to parse local projects:', e);
    return [];
  }
};

export const saveLocalProjects = (projects: Project[], userId?: string) => {
  try {
    localStorage.setItem(getLocalKey(userId), JSON.stringify(projects));
  } catch (e) {
    console.error('Failed to save local projects:', e);
  }
};

// Cloud handlers (Built-in Server Auth or Firestore)
export const fetchCloudProjects = async (user: AppUser): Promise<Project[]> => {
  if (user.provider === 'local-server') {
    return fetchServerProjects();
  }

  const path = 'projects';
  try {
    const ownedQuery = query(
      collection(db, path),
      where('userId', '==', user.uid),
      limit(50)
    );
    const sharedQuery = query(
      collection(db, path),
      where('collaboratorUids', 'array-contains', user.uid),
      limit(50)
    );

    const [ownedSnap, sharedSnap] = await Promise.all([
      getDocs(ownedQuery),
      getDocs(sharedQuery),
    ]);

    const merged = new Map<string, Project>();
    ownedSnap.forEach((docSnap) => {
      merged.set(docSnap.id, normalizeProjectFromDoc(docSnap.id, docSnap.data()));
    });
    sharedSnap.forEach((docSnap) => {
      merged.set(docSnap.id, normalizeProjectFromDoc(docSnap.id, docSnap.data()));
    });

    return Array.from(merged.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
  }
};

export const saveProjectToCloud = async (project: Project, user: AppUser) => {
  if (user.provider === 'local-server') {
    await saveServerProject(project);
    return;
  }

  const path = `projects/${project.id}`;
  const projectRef = doc(db, 'projects', project.id);
  const safeTitle = (project.title && project.title.trim() ? project.title : '제목 없음').slice(0, 200);
  const safeElements = (project.elements || []).slice(0, 5000);
  const safeConnections = (project.connections || []).slice(0, 2000);
  const isCollaboratorEdit = Boolean(project.userId && project.userId !== user.uid);

  if (isCollaboratorEdit) {
    try {
      await updateDoc(projectRef, {
        title: safeTitle,
        elements: safeElements,
        connections: safeConnections,
        updatedAt: Date.now(),
      });
      markCloudProjectKnown(project.id);
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, path);
    }
    return;
  }

  if (!isKnownCloudProject(project.id)) {
    let existsInCloud = false;
    let remoteOwnerUid: string | null = null;
    try {
      const existingSnap = await getDoc(projectRef);
      existsInCloud = existingSnap.exists();
      if (existsInCloud) {
        remoteOwnerUid = existingSnap.data()?.userId ?? null;
        markCloudProjectKnown(project.id);
      }
    } catch (getErr) {
      handleFirestoreError(getErr, OperationType.GET, path);
    }

    if (!existsInCloud) {
      try {
        await setDoc(projectRef, buildOwnerFirestorePayload(project, user));
        markCloudProjectKnown(project.id);
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.CREATE, path);
      }
      return;
    }

    if (remoteOwnerUid && remoteOwnerUid !== user.uid) {
      try {
        await updateDoc(projectRef, {
          title: safeTitle,
          elements: safeElements,
          connections: safeConnections,
          updatedAt: Date.now(),
        });
      } catch (collabErr) {
        handleFirestoreError(collabErr, OperationType.UPDATE, path);
      }
      return;
    }
  }

  try {
    // Use targeted updateDoc so routine canvas saves never clobber concurrent
    // collaboratorUids / collaboratorProfiles / invitedEmails updates.
    await updateDoc(projectRef, {
      title: safeTitle,
      elements: safeElements,
      connections: safeConnections,
      camera: project.camera || { x: 0, y: 0, zoom: 1 },
      updatedAt: typeof project.updatedAt === 'number' ? project.updatedAt : Date.now(),
    });
  } catch (err: any) {
    const isMissingDoc =
      err?.code === 'not-found' ||
      (err?.code === 'permission-denied' &&
        (await getDoc(projectRef)
          .then((snap) => !snap.exists())
          .catch(() => false)));

    if (isMissingDoc) {
      unmarkCloudProjectKnown(project.id);
      try {
        await setDoc(projectRef, buildOwnerFirestorePayload(project, user));
        markCloudProjectKnown(project.id);
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.CREATE, path);
      }
    } else {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }
};

export const deleteProjectFromCloud = async (projectId: string, user?: AppUser | null) => {
  if (user?.provider === 'local-server') {
    await deleteServerProject(projectId);
    return;
  }

  const path = `projects/${projectId}`;
  try {
    const projectRef = doc(db, 'projects', projectId);
    await deleteDoc(projectRef);
    unmarkCloudProjectKnown(projectId);
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};
