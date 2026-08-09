import { Project, CanvasElement, Camera } from '../types';
import { db, doc, setDoc, getDoc, getDocs, deleteDoc, collection, query, where, orderBy, User } from '../firebase';

const LOCAL_STORAGE_KEY = 'game_planning_notes_projects';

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
        text: '🎮 새로운 게임 기획을 시작하세요!\n- 하단 툴바에서 [펜] 또는 [텍스트]를 선택하여 아이디어를 자유롭게 그리거나 메모를 작성해보세요.\n- [손] 이동 툴 선택 시 캔버스를 무한대로 이동 및 확대/축소할 수 있습니다.\n- 상단 [MCP 서버 연동] 메뉴로 외부 AI 어시스턴트와 연결하거나, 하단 오른쪽 [AI 어시스턴트]를 통해 기획 피드백을 받아보세요!',
        fontSize: 16,
        color: '#1f2937',
        bgColor: '#fef08a', // Sticky note yellow
        width: 480,
      }
    ],
    camera: { x: 0, y: 0, zoom: 1 },
    createdAt: now,
    updatedAt: now,
  };
};

// Local storage handlers
export const getLocalProjects = (): Project[] => {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch (e) {
    console.error('Failed to parse local projects:', e);
    return [];
  }
};

export const saveLocalProjects = (projects: Project[]) => {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(projects));
  } catch (e) {
    console.error('Failed to save local projects:', e);
  }
};

// Firestore handlers
export const fetchCloudProjects = async (user: User): Promise<Project[]> => {
  try {
    const q = query(
      collection(db, 'projects'),
      where('userId', '==', user.uid)
    );
    const snapshot = await getDocs(q);
    const list: Project[] = [];
    snapshot.forEach((doc) => {
      const data = doc.data();
      list.push({
        id: doc.id,
        userId: data.userId,
        title: data.title || '제목 없음',
        elements: data.elements || [],
        camera: data.camera || { x: 0, y: 0, zoom: 1 },
        createdAt: data.createdAt || Date.now(),
        updatedAt: data.updatedAt || Date.now(),
      });
    });
    // Sort descending by updatedAt
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (e) {
    console.error('Failed to fetch cloud projects:', e);
    return [];
  }
};

export const saveProjectToCloud = async (project: Project, user: User) => {
  try {
    const projectRef = doc(db, 'projects', project.id);
    const payload = {
      ...project,
      userId: user.uid,
      updatedAt: Date.now(),
    };
    await setDoc(projectRef, payload, { merge: true });
  } catch (e) {
    console.error('Failed to save project to cloud:', e);
  }
};

export const deleteProjectFromCloud = async (projectId: string) => {
  try {
    const projectRef = doc(db, 'projects', projectId);
    await deleteDoc(projectRef);
  } catch (e) {
    console.error('Failed to delete project from cloud:', e);
  }
};
