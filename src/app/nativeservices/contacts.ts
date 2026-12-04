
export interface Contacts {
  id?: number;
  [key: string]: string | number | undefined;
}

export interface ContactMetadata {
  key: string;
  value: string;
}
