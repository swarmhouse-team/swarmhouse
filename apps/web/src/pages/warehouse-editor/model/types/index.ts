export enum EditorTabType {
  ADD = 'ADD',
  OBJECT = 'OBJECT',
  TASKS = 'TASKS',
  LIST = 'LIST',
  CHECK = 'CHECK',
}

export const isEditorTabType = (value: string): value is EditorTabType =>
  (Object.values(EditorTabType) as string[]).includes(value);
