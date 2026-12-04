
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Contacts } from './contacts';

@Injectable({
  providedIn: 'root'
})
export class NativeContactDbService {

  private readonly DB_NAME = 'UnityCustomUsersNativeDB_V1';
  private readonly DB_VERSION = 1;

  private readonly CONTACT_STORE = 'contacts';
  private readonly METADATA_STORE = 'metadata';

  private db: IDBDatabase | null = null;
  private cachedContacts: Contacts[] = [];

  constructor(private http: HttpClient) {}

  // --------------------------------------------------
  // Open native IndexedDB
  // --------------------------------------------------

  private openDatabase(): Promise<IDBDatabase> {

    if (this.db) {
      return Promise.resolve(this.db);
    }

    return new Promise((resolve, reject) => {

      const request = indexedDB.open(
        this.DB_NAME,
        this.DB_VERSION
      );

      request.onupgradeneeded = () => {

        const database = request.result;

        if (!database.objectStoreNames.contains(this.CONTACT_STORE)) {
          database.createObjectStore(this.CONTACT_STORE, {
            keyPath: 'id',
            autoIncrement: true
          });
        }

        if (!database.objectStoreNames.contains(this.METADATA_STORE)) {
          database.createObjectStore(this.METADATA_STORE, {
            keyPath: 'key'
          });
        }
      };

      request.onsuccess = () => {

        this.db = request.result;

        this.db.onversionchange = () => {
          this.db?.close();
          this.db = null;
        };

        resolve(this.db);
      };

      request.onerror = () => {
        reject(request.error);
      };

      request.onblocked = () => {
        reject(new Error(
          'Database upgrade is blocked by another open connection.'
        ));
      };
    });
  }

  // --------------------------------------------------
  // Download CSV
  // --------------------------------------------------


async downloadAndRefreshContacts(csvUrl: string): Promise<void> {

  const benchmark: any[] = [];
  const totalStart = performance.now();

  try {

    // Step 1: Download CSV
    let start = performance.now();

    const csvText = await firstValueFrom(
      this.http.get(csvUrl, {
        responseType: 'text'
      })
    );

    benchmark.push({
      Operation: 'CSV Download',
      Time: `${(performance.now() - start).toFixed(2)} ms`,
      Details: `${(new Blob([csvText]).size / 1024).toFixed(2)} KB`
    });

    // Step 2: Parse CSV
    start = performance.now();

    const parsedData = this.parseCsv(csvText);

    benchmark.push({
      Operation: 'CSV Parsing',
      Time: `${(performance.now() - start).toFixed(2)} ms`,
      Details: `${parsedData.contacts.length} contacts`
    });

    if (!parsedData.headers.length) {
      throw new Error('CSV does not contain a header row.');
    }

    if (!parsedData.contacts.length) {
      throw new Error('CSV does not contain any contact records.');
    }

    // Step 3: Save to IndexedDB
    start = performance.now();

    await this.saveContacts(
      parsedData.contacts,
      parsedData.headers
    );

    benchmark.push({
      Operation: 'IndexedDB Insert',
      Time: `${(performance.now() - start).toFixed(2)} ms`,
      Details: `${parsedData.contacts.length} records`
    });

    // Step 4: Load contacts into memory
    start = performance.now();

    this.cachedContacts = await this.loadContacts();

    benchmark.push({
      Operation: 'Load Into Memory',
      Time: `${(performance.now() - start).toFixed(2)} ms`,
      Details: `${this.cachedContacts.length} contacts`
    });

    benchmark.push({
      Operation: 'TOTAL',
      Time: `${(performance.now() - totalStart).toFixed(2)} ms`,
      Details: 'CSV download and refresh completed'
    });

    console.log('CSV Download Benchmark');
    console.table(benchmark);

  } catch (error) {

    benchmark.push({
      Operation: 'FAILED',
      Time: `${(performance.now() - totalStart).toFixed(2)} ms`,
      Details: String(error)
    });

    console.log('CSV Download Benchmark (Failed)');
    console.table(benchmark);

    console.error('CSV download failed:', error);

    throw error;
  }
}


  // --------------------------------------------------
  // CSV parser
  // Supports quoted commas, escaped quotes and newlines
  // --------------------------------------------------

  private parseCsv(csvText: string): {
    headers: string[];
    contacts: Contacts[];
  } {

    const rows: string[][] = [];

    let row: string[] = [];
    let field = '';
    let insideQuotes = false;

    const text = csvText.replace(/^\uFEFF/, '');

    for (let i = 0; i < text.length; i++) {

      const char = text[i];

      if (char === '"') {

        if (insideQuotes && text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          insideQuotes = !insideQuotes;
        }

      } else if (char === ',' && !insideQuotes) {

        row.push(field);
        field = '';

      } else if ((char === '\n' || char === '\r') && !insideQuotes) {

        if (char === '\r' && text[i + 1] === '\n') {
          i++;
        }

        row.push(field);

        if (row.some(value => value.trim() !== '')) {
          rows.push(row);
        }

        row = [];
        field = '';

      } else {

        field += char;
      }
    }

    // Add the final field and row
    row.push(field);

    if (row.some(value => value.trim() !== '')) {
      rows.push(row);
    }

    if (!rows.length) {
      return { headers: [], contacts: [] };
    }

    const headers = rows[0].map(header => header.trim());

    const contacts: Contacts[] = rows.slice(1).map(values => {

      const contact: Contacts = {};

      headers.forEach((header, index) => {
        contact[header] = values[index]?.trim() ?? '';
      });

      return contact;
    });

    return { headers, contacts };
  }

  // --------------------------------------------------
  // Save contacts and metadata in native IndexedDB
  // --------------------------------------------------

  private async saveContacts(
    contacts: Contacts[],
    headers: string[]
  ): Promise<void> {

    const database = await this.openDatabase();

    return new Promise((resolve, reject) => {

      const transaction = database.transaction(
        [this.CONTACT_STORE, this.METADATA_STORE],
        'readwrite'
      );

      const contactStore = transaction.objectStore(
        this.CONTACT_STORE
      );

      const metadataStore = transaction.objectStore(
        this.METADATA_STORE
      );

      // Remove previously downloaded contacts
      contactStore.clear();

      // Save new contacts
      contacts.forEach(contact => {
        contactStore.add(contact);
      });

      // Save dynamic CSV headers
      metadataStore.put({
        key: 'csvSchemaHeaders',
        value: JSON.stringify(headers)
      });

      transaction.oncomplete = () => resolve();

      transaction.onerror = () => {
        reject(transaction.error);
      };

      transaction.onabort = () => {
        reject(transaction.error || new Error('Database transaction aborted.'));
      };
    });
  }

  // --------------------------------------------------
  // Load contacts from native IndexedDB
  // --------------------------------------------------

  async loadContacts(): Promise<Contacts[]> {

    const database = await this.openDatabase();

    return new Promise((resolve, reject) => {

      const transaction = database.transaction(
        [this.CONTACT_STORE],
        'readonly'
      );

      const store = transaction.objectStore(
        this.CONTACT_STORE
      );

      const request = store.getAll();

      request.onsuccess = () => {
        resolve(request.result as Contacts[]);
      };

      request.onerror = () => {
        reject(request.error);
      };
    });
  }

  // --------------------------------------------------
  // Load dynamic CSV headers from metadata
  // --------------------------------------------------

  async loadHeaders(): Promise<string[]> {

    const database = await this.openDatabase();

    return new Promise((resolve, reject) => {

      const transaction = database.transaction(
        [this.METADATA_STORE],
        'readonly'
      );

      const store = transaction.objectStore(
        this.METADATA_STORE
      );

      const request = store.get('csvSchemaHeaders');

      request.onsuccess = () => {

        const metadata = request.result;

        resolve(
          metadata?.value
            ? JSON.parse(metadata.value)
            : []
        );
      };

      request.onerror = () => {
        reject(request.error);
      };
    });
  }

  // --------------------------------------------------
  // Load existing contacts into memory
  // --------------------------------------------------

  async loadContactsIntoMemory(): Promise<Contacts[]> {

    this.cachedContacts = await this.loadContacts();

    return this.cachedContacts;
  }

  // --------------------------------------------------
  // Search contacts in memory
  // --------------------------------------------------

  
searchContacts(query: string): Contacts[] {

  const totalStart = performance.now();
  const benchmark: any[] = [];

  const searchText = query.trim().toLowerCase();

  if (!searchText) {
    return this.cachedContacts;
  }

  // Perform search
  const searchStart = performance.now();

  const results = this.cachedContacts.filter(contact => {

    return Object.entries(contact).some(([key, value]) => {

      if (key === 'id' || value == null) {
        return false;
      }

      return String(value)
        .toLowerCase()
        .includes(searchText);
    });

  });

  const searchTime = performance.now() - searchStart;

  benchmark.push({
    Operation: 'Contact Search',
    Time: `${searchTime.toFixed(2)} ms`,
    Details: `Query: ${searchText}`
  });

  benchmark.push({
    Operation: 'Records Scanned',
    Time: '-',
    Details: this.cachedContacts.length
  });

  benchmark.push({
    Operation: 'Matching Records',
    Time: '-',
    Details: results.length
  });

  benchmark.push({
    Operation: 'TOTAL',
    Time: `${(performance.now() - totalStart).toFixed(2)} ms`,
    Details: 'Search completed'
  });

  console.log(`Contact Search Benchmark: ${searchText}`);
  console.table(benchmark);

  return results;
}


  // --------------------------------------------------
  // Get total contacts
  // --------------------------------------------------

  getTotalContacts(): number {
    return this.cachedContacts.length;
  }

  // --------------------------------------------------
  // Close database connection
  // --------------------------------------------------

  closeDatabase(): void {

    this.db?.close();
    this.db = null;
  }
}
