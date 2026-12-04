export interface Contact {
    id?: number;

    // Supports dynamic CSV columns.
    [key: string]: unknown;
}

export interface ContactMetadata {
    key: string;
    value: string;
}

export interface SearchIndexEntry {
    token: string;
    contactId: number;
}