export interface Contact {
     id?: number; // Auto-generated IndexedDB ID

  [key: string]: string | number | undefined;
}

export interface ContactMetadata {
    key: string;
    value:  string | number;
}