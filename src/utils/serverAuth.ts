import { AppUser, Project } from '../types';

// Strictly in-memory session storage (never persisted to localStorage/sessionStorage)
let authToken: string | null = null;
let currentServerUser: AppUser | null = null;

type ServerAuthListener = (user: AppUser | null) => void;
const listeners = new Set<ServerAuthListener>();

const notifyListeners = () => {
  listeners.forEach((listener) => {
    try {
      listener(currentServerUser);
    } catch {
      // Ignore listener errors
    }
  });
};

const setServerSession = (token: string | null, user: AppUser | null) => {
  authToken = token;
  currentServerUser = user;
  notifyListeners();
};

export const getCurrentServerUser = (): AppUser | null => currentServerUser;

export const onServerAuthChange = (listener: ServerAuthListener): (() => void) => {
  listeners.add(listener);
  listener(currentServerUser);
  return () => {
    listeners.delete(listener);
  };
};

const parseJsonSafe = async (res: Response): Promise<any> => {
  try {
    return await res.json();
  } catch {
    return null;
  }
};

export const registerWithServerEmail = async (
  email: string,
  password: string,
  displayName?: string
): Promise<AppUser> => {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: email.trim(),
      password,
      displayName: displayName?.trim() || undefined,
    }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || !data?.token || !data?.user) {
    throw new Error(data?.error || '이메일 회원가입에 실패했습니다.');
  }
  const user: AppUser = {
    uid: String(data.user.uid),
    email: data.user.email || null,
    displayName: data.user.displayName || null,
    photoURL: null,
    provider: 'local-server',
  };
  setServerSession(String(data.token), user);
  return user;
};

export const loginWithServerEmail = async (
  email: string,
  password: string
): Promise<AppUser> => {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: email.trim(),
      password,
    }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || !data?.token || !data?.user) {
    throw new Error(data?.error || '이메일 로그인에 실패했습니다.');
  }
  const user: AppUser = {
    uid: String(data.user.uid),
    email: data.user.email || null,
    displayName: data.user.displayName || null,
    photoURL: null,
    provider: 'local-server',
  };
  setServerSession(String(data.token), user);
  return user;
};

export const logoutServerUser = async (): Promise<void> => {
  const token = authToken;
  setServerSession(null, null);
  if (token) {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
    } catch {
      // Session already cleared locally
    }
  }
};

const requireAuthHeader = (): Record<string, string> => {
  if (!authToken) {
    throw new Error('로그인이 필요합니다.');
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${authToken}`,
  };
};

export const fetchServerProjects = async (): Promise<Project[]> => {
  const res = await fetch('/api/projects', {
    method: 'GET',
    headers: requireAuthHeader(),
  });
  if (res.status === 401) {
    setServerSession(null, null);
    throw new Error('로그인 세션이 만료되었습니다.');
  }
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(data?.error || '프로젝트 목록을 불러오지 못했습니다.');
  }
  return Array.isArray(data?.projects) ? data.projects : [];
};

export const saveServerProject = async (project: Project): Promise<void> => {
  const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}`, {
    method: 'PUT',
    headers: requireAuthHeader(),
    body: JSON.stringify({
      title: project.title,
      elements: project.elements,
      connections: project.connections || [],
      camera: project.camera,
      createdAt: project.createdAt,
    }),
  });
  if (res.status === 401) {
    setServerSession(null, null);
    throw new Error('로그인 세션이 만료되었습니다.');
  }
  if (!res.ok) {
    const data = await parseJsonSafe(res);
    throw new Error(data?.error || '프로젝트 저장에 실패했습니다.');
  }
};

export const deleteServerProject = async (projectId: string): Promise<void> => {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
    headers: requireAuthHeader(),
  });
  if (res.status === 401) {
    setServerSession(null, null);
    throw new Error('로그인 세션이 만료되었습니다.');
  }
  if (!res.ok && res.status !== 404) {
    const data = await parseJsonSafe(res);
    throw new Error(data?.error || '프로젝트 삭제에 실패했습니다.');
  }
};

export interface CollaboratorCursor {
  uid: string;
  displayName: string;
  email: string;
  x: number;
  y: number;
  updatedAt: number;
}

export const fetchCollaborators = async (projectId: string): Promise<string[]> => {
  const token = (window as any).__serverAuthToken || null; // Will support token getter if needed
  // We can also retrieve token via internal helper or fetch directly
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/collaborators`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(() => {
        try {
          return requireAuthHeader();
        } catch {
          return {};
        }
      })(),
    },
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) return [];
  return Array.isArray(data?.collaborators) ? data.collaborators : [];
};

export const addCollaborator = async (projectId: string, email: string): Promise<string[]> => {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/collaborators`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...requireAuthHeader(),
    },
    body: JSON.stringify({ email }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(data?.error || '공동 작업자 초대 실패');
  }
  return Array.isArray(data?.collaborators) ? data.collaborators : [];
};

export const removeCollaborator = async (projectId: string, email: string): Promise<string[]> => {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/collaborators`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      ...requireAuthHeader(),
    },
    body: JSON.stringify({ email }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(data?.error || '공동 작업자 삭제 실패');
  }
  return Array.isArray(data?.collaborators) ? data.collaborators : [];
};

export const sendCursorPosition = async (projectId: string, x: number, y: number): Promise<CollaboratorCursor[]> => {
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/cursor`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...requireAuthHeader(),
      },
      body: JSON.stringify({ x, y }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok) return [];
    return Array.isArray(data?.cursors) ? data.cursors : [];
  } catch {
    return [];
  }
};
