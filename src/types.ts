export type ToolType = 'move' | 'lasso' | 'pen' | 'text' | 'eraser' | 'connect';

export interface Point {
  x: number;
  y: number;
}

export interface PathElement {
  id: string;
  type: 'path';
  points: Point[];
  strokeColor: string;
  strokeWidth: number;
}

export interface TextElement {
  id: string;
  type: 'text';
  x: number;
  y: number;
  text: string;
  fontSize: number;
  color: string;
  bgColor?: string; // Light sticky note background or transparent
  width?: number;
  height?: number;
  rotation?: number;
}

export interface NoteConnection {
  id: string;
  fromId: string;
  toId: string;
  color?: string;
  label?: string;
}

export type CanvasElement = PathElement | TextElement;

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface CollaboratorProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  joinedAt: number;
}

export interface CollaboratorCursor {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
  x: number;
  y: number;
  color: string;
  updatedAt: number;
}

export interface ProjectInvite {
  id: string;
  projectId: string;
  projectTitle: string;
  ownerUid: string;
  ownerEmail: string | null;
  ownerName: string | null;
  recipientEmail: string;
  recipientUid: string | null;
  recipientName: string | null;
  recipientPhotoURL: string | null;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
  updatedAt: number;
}

export interface Project {
  id: string;
  userId?: string;
  ownerEmail?: string | null;
  ownerName?: string | null;
  title: string;
  elements: CanvasElement[];
  connections?: NoteConnection[];
  camera: Camera;
  invitedEmails?: string[];
  collaboratorUids?: string[];
  collaboratorProfiles?: CollaboratorProfile[];
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

export interface AppUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  provider: 'firebase' | 'local-server';
}
