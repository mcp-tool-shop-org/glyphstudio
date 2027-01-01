export type ToastLevel = 'info' | 'success' | 'error';

export interface ToastMessage {
  id: string;
  level: ToastLevel;
  message: string;
}

type Listener = (messages: ToastMessage[]) => void;

let messages: ToastMessage[] = [];
const listeners = new Set<Listener>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const paused = new Set<string>();

const AUTO_DISMISS_MS = 4000;
const MAX_TOASTS = 4;

function notify() {
  listeners.forEach((l) => l([...messages]));
}

function add(level: ToastLevel, message: string) {
  const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const entry: ToastMessage = { id, level, message };
  const oldest = messages.find(m => !paused.has(m.id));
  if (messages.length >= MAX_TOASTS && oldest) remove(oldest.id);
  messages = [...messages, entry];
  schedule(id);
  notify();
}

function schedule(id: string) {
  timers.set(id, setTimeout(() => dismiss(id), AUTO_DISMISS_MS));
}

export function pause(id: string) {
  const timer = timers.get(id);
  if (timer !== undefined) { clearTimeout(timer); timers.delete(id); }
  paused.add(id);
}

export function resume(id: string) {
  if (paused.delete(id) && messages.some(m => m.id === id)) schedule(id);
}

function remove(id: string) {
  pause(id);
  paused.delete(id);
  messages = messages.filter((m) => m.id !== id);
}

export function dismiss(id: string) {
  remove(id);
  notify();
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  listener([...messages]);
  return () => listeners.delete(listener);
}

/** Imperative toast API — use from anywhere (no React context required). */
export const toast = {
  info: (message: string) => add('info', message),
  success: (message: string) => add('success', message),
  error: (message: string) => add('error', message),
};
