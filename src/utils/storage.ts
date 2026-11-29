import { AppUser, Project } from '../types';
import { auth, db, doc, setDoc, getDocs, deleteDoc, collection, query, where } from '../firebase';
import { fetchServerProjects, saveServerProject, deleteServerProject } from './serverAuth';

const LOCAL_STORAGE_KEY = 'game_planning_notes_projects';

enum OperationType {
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

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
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
        bgColor: '#fef08a', // Sticky note yellow
        width: 480,
      }
    ],
    connections: [],
    camera: { x: 0, y: 0, zoom: 1 },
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
    const q = query(
      collection(db, path),
      where('userId', '==', user.uid)
    );
    const snapshot = await getDocs(q);
    const list: Project[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      list.push({
        id: docSnap.id,
        userId: data.userId,
        title: data.title || '제목 없음',
        elements: data.elements || [],
        connections: data.connections || [],
        camera: data.camera || { x: 0, y: 0, zoom: 1 },
        createdAt: data.createdAt || Date.now(),
        updatedAt: data.updatedAt || Date.now(),
      });
    });
    // Sort descending by updatedAt
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, path);
    return [];
  }
};

export const saveProjectToCloud = async (project: Project, user: AppUser) => {
  if (user.provider === 'local-server') {
    await saveServerProject(project);
    return;
  }

  const path = `projects/${project.id}`;
  try {
    const projectRef = doc(db, 'projects', project.id);
    const payload = {
      ...project,
      connections: project.connections || [],
      userId: user.uid,
      updatedAt: Date.now(),
    };
    await setDoc(projectRef, payload, { merge: true });
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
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
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
};
