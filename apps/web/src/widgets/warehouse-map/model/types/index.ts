export enum EditorTool {
  SELECT = 'SELECT',
  OBSTACLE = 'OBSTACLE',
  STATION = 'STATION',
  ROBOT = 'ROBOT',
  ERASE = 'ERASE',
}

export enum SelectionType {
  OBSTACLE = 'OBSTACLE',
  STATION = 'STATION',
  ROBOT = 'ROBOT',
}

export interface Selection {
  type: SelectionType;
  id: string;
}
