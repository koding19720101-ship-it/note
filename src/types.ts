export type ToolType = 'move' | 'pen' | 'text' | 'eraser';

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
}

export type CanvasElement = PathElement | TextElement;

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Project {
  id: string;
  userId?: string;
  title: string;
  elements: CanvasElement[];
  camera: Camera;
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}
