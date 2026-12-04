import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import Dexie, { Table } from 'dexie';
import { firstValueFrom } from 'rxjs';
import { Contact, ContactMetadata, SearchIndexEntry } from './contact';



@Injectable({
    providedIn: 'root'
})
export class ContactSearchDbService extends Dexie {

    // Original dynamic contact records.
    contacts!: Table<Contact, number>;

    // CSV headers and search-index metadata.
    metadata!: Table<ContactMetadata, string>;

    // Bigram search index.
    searchIndex!: Table<
        SearchIndexEntry,
        [string, number]
    >;

    // Dynamic CSV headers displayed in the component.
    columnNames: string[] = [];

    // In-memory cache for retrieving matching contacts.
    private cachedContacts: Contact[] = [];

    // Fast lookup of contacts using their IndexedDB IDs.
    private contactsById = new Map<number, Contact>();

    // Search-index format version.
    private readonly SEARCH_INDEX_VERSION = '1';

    // Batch sizes.
    private readonly CONTACT_BATCH_SIZE = 500;
    private readonly INDEX_BATCH_SIZE = 5000;


    constructor(private http: HttpClient) {

        // Separate database from the existing implementation.
        super('UnityCustomUsersSearchDB_V1');

       this.version(1).stores({
  contacts: '++id',
  metadata: 'key'
});

        console.log('New database:', this.name);
        console.log('Dexie version:', this.verno);
    }


    // ==================================================
    // CSV DOWNLOAD
    // ==================================================

    async downloadAndRefreshContacts(
        csvUrl: string
    ): Promise<void> {

        const totalStartTime = performance.now();

        console.log('====================================');
        console.log('CSV DOWNLOAD STARTED');
        console.log('CSV URL:', csvUrl);
        console.log('====================================');

        try {

            const downloadStartTime = performance.now();

            // Prevent browser/proxy cache from returning an old CSV.
            const freshUrl =
                `${csvUrl}${csvUrl.includes('?') ? '&' : '?'}_=${Date.now()}`;

            const response = await firstValueFrom(
                this.http.get(freshUrl, {
                    responseType: 'text',
                    observe: 'response'
                })
            );

            const downloadTime =
                performance.now() - downloadStartTime;

            const csv = response.body ?? '';

            if (!csv.trim()) {
                throw new Error('Downloaded CSV is empty.');
            }

            const fileSizeKB =
                new Blob([csv]).size / 1024;


            // ------------------------------------------
            // PARSE CSV
            // ------------------------------------------

            const parseStartTime = performance.now();

            const parsedData = this.parseCsv(csv);

            const parsedContacts = parsedData.contacts;

            this.columnNames = parsedData.headers;

            const parseTime =
                performance.now() - parseStartTime;


            // ------------------------------------------
            // SAVE CONTACTS AND SEARCH INDEX
            // ------------------------------------------

            const databaseStartTime = performance.now();

            const savedContacts: Contact[] = [];

            await this.transaction(
                'rw',
                this.contacts,
                this.metadata,
                async () => {

                    // Clear old data.
                    await this.contacts.clear();

                    // Process contacts in batches.
                    for (
                        let i = 0;
                        i < parsedContacts.length;
                        i += this.CONTACT_BATCH_SIZE
                    ) {

                        const batch = parsedContacts.slice(
                            i,
                            i + this.CONTACT_BATCH_SIZE
                        );

                        // Save contacts and retrieve their generated IDs.
                        const generatedIds =
                            await this.contacts.bulkAdd(
                                batch,
                                { allKeys: true }
                            );

                        const indexEntries: SearchIndexEntry[] = [];

                        for (let j = 0; j < batch.length; j++) {

                            const contactId = Number(generatedIds[j]);

                            const contactWithId: Contact = {
                                ...batch[j],
                                id: contactId
                            };

                            savedContacts.push(contactWithId);

                            // Create bigrams from all dynamic fields.
                            indexEntries.push(
                                ...this.createSearchIndexEntries(
                                    contactWithId,
                                    contactId
                                )
                            );
                        }

                    
                    }

                    // Store dynamic CSV headers.
                    await this.metadata.put({
                        key: 'csvSchemaHeaders',
                        value: JSON.stringify(this.columnNames)
                    });

                    // Mark the index as successfully built.
                    await this.metadata.put({
                        key: 'searchIndexVersion',
                        value: this.SEARCH_INDEX_VERSION
                    });
                }
            );

            const databaseTime =
                performance.now() - databaseStartTime;

            // Update memory only after the transaction succeeds.
            this.setCachedContacts(savedContacts);

            const totalTime =
                performance.now() - totalStartTime;

            console.log('CSV DOWNLOAD COMPLETED');

            console.table([{
                Operation: 'CSV Download and Indexing',
                DownloadTimeMs: downloadTime.toFixed(2),
                ParsingTimeMs: parseTime.toFixed(2),
                DatabaseAndIndexTimeMs: databaseTime.toFixed(2),
                TotalTimeMs: totalTime.toFixed(2),
                TotalContacts: savedContacts.length,
                TotalColumns: this.columnNames.length,
                FileSizeKB: fileSizeKB.toFixed(2)
            }]);

        } catch (error) {

            console.error('CSV download failed:', error);

            throw error;
        }
    }


    // ==================================================
    // CSV PARSING
    // ==================================================

    private parseCsv(csvText: string): {
        headers: string[];
        contacts: Contact[];
    } {

        const rows = csvText
            .replace(/^\uFEFF/, '')
            .trim()
            .split(/\r?\n/);

        if (rows.length < 2) {
            return {
                headers: [],
                contacts: []
            };
        }

        const originalHeaders = rows[0]
            .split(',')
            .map(header => header.trim());

        // Ignore CSV ID because IndexedDB generates its own ID.
        const headers = originalHeaders.filter(header =>
            header !== '' &&
            header.toLowerCase() !== 'id'
        );

        const contacts: Contact[] = [];

        for (const row of rows.slice(1)) {

            if (!row.trim()) {
                continue;
            }

            const values = row.split(',');

            const contact: Contact = {};

            originalHeaders.forEach((header, index) => {

                if (
                    !header ||
                    header.toLowerCase() === 'id'
                ) {
                    return;
                }

                contact[header] = values[index]?.trim() ?? '';
            });

            contacts.push(contact);
        }

        return {
            headers,
            contacts
        };
    }


    // ==================================================
    // BIGRAM GENERATION
    // ==================================================

    private generateBigrams(value: string): string[] {

        const normalizedValue = value
            .trim()
            .toLowerCase();

        const tokens = new Set<string>();

        for (
            let i = 0;
            i < normalizedValue.length - 1;
            i++
        ) {

            tokens.add(
                normalizedValue.substring(i, i + 2)
            );
        }

        return Array.from(tokens);
    }


    // Generate bigrams from every field of a contact.
    private createSearchIndexEntries(
        contact: Contact,
        contactId: number
    ): SearchIndexEntry[] {

        const uniqueTokens = new Set<string>();

        Object.entries(contact).forEach(([key, value]) => {

            // Do not index IndexedDB ID.
            if (key.toLowerCase() === 'id') {
                return;
            }

            const fieldValue = String(value ?? '')
                .trim()
                .toLowerCase();

            if (!fieldValue) {
                return;
            }

            this.generateBigrams(fieldValue)
                .forEach(token => uniqueTokens.add(token));
        });

        return Array.from(uniqueTokens).map(token => ({
            token,
            contactId
        }));
    }


    


    // ==================================================
    // IN-MEMORY CACHE
    // ==================================================

    private setCachedContacts(contacts: Contact[]): void {

        this.cachedContacts = contacts;

        this.contactsById.clear();

        for (const contact of contacts) {

            const contactId = Number(contact.id);

            if (Number.isFinite(contactId)) {
                this.contactsById.set(contactId, contact);
            }
        }
    }


    // ==================================================
    // SEARCH INDEX INITIALIZATION
    // ==================================================

    private async rebuildSearchIndex(): Promise<void> {

        const startTime = performance.now();

        let totalIndexEntries = 0;

        await this.transaction(
            'rw',
            this.contacts,
            this.searchIndex,
            this.metadata,
            async () => {

                await this.searchIndex.clear();

                for (
                    let i = 0;
                    i < this.cachedContacts.length;
                    i += this.CONTACT_BATCH_SIZE
                ) {

                    const batch = this.cachedContacts.slice(
                        i,
                        i + this.CONTACT_BATCH_SIZE
                    );

                    const entries: SearchIndexEntry[] = [];

                    for (const contact of batch) {

                        const contactId = Number(contact.id);

                        if (!Number.isFinite(contactId)) {
                            continue;
                        }

                        entries.push(
                            ...this.createSearchIndexEntries(
                                contact,
                                contactId
                            )
                        );
                    }


                    totalIndexEntries += entries.length;
                }

                await this.metadata.put({
                    key: 'searchIndexVersion',
                    value: this.SEARCH_INDEX_VERSION
                });
            }
        );

        console.table([{
            Operation: 'Search Index Rebuild',
            TotalContacts: this.cachedContacts.length,
            TotalIndexEntries: totalIndexEntries,
            TimeMs: Number(
                (performance.now() - startTime).toFixed(2)
            )
        }]);
    }


    private async ensureSearchIndex(): Promise<void> {

        const indexMetadata =
            await this.metadata.get('searchIndexVersion');

        if (
            !indexMetadata ||
            indexMetadata.value !== this.SEARCH_INDEX_VERSION
        ) {

            console.log('Building search index...');

            await this.rebuildSearchIndex();

        } else {

            console.log('Existing search index is valid.');
        }
    }


    // ==================================================
    // LOAD EXISTING CONTACTS
    // ==================================================

    async loadExistingContacts(): Promise<Contact[]> {

        await this.open();

        const startTime = performance.now();

        const storedContacts = await this.contacts.toArray();

        this.setCachedContacts(storedContacts);

        // Restore dynamic headers after browser refresh.
        const headerMetadata =
            await this.metadata.get('csvSchemaHeaders');

        if (headerMetadata?.value) {

            this.columnNames = JSON.parse(
                headerMetadata.value
            );
        }

        // Build the index only if it is missing or outdated.
        if (storedContacts.length > 0) {
            await this.ensureSearchIndex();
        }

        console.table([{
            Operation: 'Load Existing Contacts',
            TotalContacts: storedContacts.length,
            TimeMs: Number(
                (performance.now() - startTime).toFixed(2)
            )
        }]);

        return this.cachedContacts;
    }


    // ==================================================
    // CONTACT SEARCH
    // ==================================================
async searchContacts(query: string): Promise<Contact[]> {

   const totalStartTime = performance.now();

    console.log('====================================');
    console.log('CONTACT SEARCH STARTED');
    console.log('Search Text:', query);
    console.log('====================================');

    try {

        // ------------------------------------------
        // SEARCH CONTACTS
        // ------------------------------------------

        const searchStartTime = performance.now();
        const searchText = query.trim().toLowerCase();

        if (!searchText) {
          return this.cachedContacts;
        }

        const results= this.cachedContacts.filter(contact =>
          Object.entries(contact).some(([key, value]) =>
            key !== 'id' &&
            value != null &&
            String(value).toLowerCase().includes(searchText)
          )
        );

         const searchTime =
            performance.now() - searchStartTime;

        const totalTime =
            performance.now() - totalStartTime;

        // ------------------------------------------
        // SEARCH BENCHMARK
        // ------------------------------------------

        console.log('CONTACT SEARCH COMPLETED');

        console.table([{
            Operation: 'Contact Search',
            SearchText: searchText,
            SearchTimeMs: searchTime.toFixed(2),
            TotalTimeMs: totalTime.toFixed(2),
            TotalResults: results.length,
            Status: 'SUCCESS'
        }]);

        return results;
    } catch (error) {

        const totalTime =
            performance.now() - totalStartTime;

        console.table([{
            Operation: 'Contact Search',
            SearchText: query,
            TotalTimeMs: totalTime.toFixed(2),
            TotalResults: 0,
            Status: 'FAILED'
        }]);

        console.error('Contact search failed:', error);

        throw error;
    }  
}


    // ==================================================
    // DATABASE INFORMATION
    // ==================================================

    async getContactCount(): Promise<number> {

        return this.contacts.count();
    }

}