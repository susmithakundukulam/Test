import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import Dexie, { Table } from 'dexie';
import { firstValueFrom } from 'rxjs';

import { Contact, ContactMetadata } from './contact-search.model';

@Injectable({
    providedIn: 'root'
})
export class LocalContactSearchService extends Dexie {

    columnNames: string[] = [];

    // Store actual contacts.
    contacts!: Table<Contact, number>;

    // Store CSV refresh information.
    metadata!: Table<ContactMetadata, string>;

    // Refresh CSV every 3 days.
    private readonly refreshInterval =
        3 * 24 * 60 * 60 * 1000;

    // Keep contacts in memory for repeated searches.
    private cachedContacts: Contact[] = [];

    private schemaVersion = 0;


    constructor(private http: HttpClient) {
        super('UnityCustomUsersDB_V4');


        this.version(0.1).stores({
            contacts: '++id',
            metadata: 'key'
        });

        
        console.log('Database name:', this.name);
console.log('Database version:', this.verno);
    }

    get currentSchemaVersion(): string {
        return this.schemaVersion.toFixed(1);
    }

    // Download the CSV, parse it, and replace the contacts in IndexedDB.
    // Benchmark each stage so we can identify performance bottlenecks.
    private async downloadAndSaveCsv(csvUrl: string): Promise<number> {

        // Record the starting time of the complete refresh operation.
        const totalStartTime = performance.now();

        // Record the time immediately before starting the HTTP request.
        const downloadStartTime = performance.now();

        console.log('==========================================');
        console.log('CSV DOWNLOAD STARTED');
        console.log('Started at:', new Date().toLocaleString());
        console.log('==========================================');

        try {

            const freshUrl = `${csvUrl}${csvUrl.includes('?') ? '&' : '?'}_=${Date.now()}`;

            // Download CSV as text and retain the HTTP response headers.
            const response = await firstValueFrom(
                this.http.get(freshUrl, {
                    responseType: 'text',
                    observe: 'response'
                })
            );

            // Calculate how long the HTTP request took.
            const downloadTime = performance.now() - downloadStartTime;

            // Get the downloaded CSV text.
            const csv = response.body ?? '';

            // Calculate the size of the downloaded, decompressed CSV text.
            const fileSizeBytes = new Blob([csv]).size;

            const fileSizeKB = fileSizeBytes / 1024;
            const fileSizeMB = fileSizeBytes / (1024 * 1024);

            // Content-Length may not be available to JavaScript.
            // If exposed by the server, log its reported value separately.
            const contentLength = response.headers.get('Content-Length');

            console.log('CSV DOWNLOAD COMPLETED');

            // console.table({
            //     'Download Time': `${downloadTime.toFixed(2)} ms`,
            //     'CSV Size (Bytes)': fileSizeBytes,
            //     'CSV Size (KB)': `${fileSizeKB.toFixed(2)} KB`,
            //     'CSV Size (MB)': `${fileSizeMB.toFixed(3)} MB`,
            //     'Content-Length Header': contentLength ?? 'Not available'
            // });

            // -------------------------------
            // CSV PARSING BENCHMARK
            // -------------------------------

            const parseStartTime = performance.now();

            // 2. Extract headers (excluding CSV ID)
            const rows = csv.trim().split(/\r?\n/);

            const headers = rows[0]
                .split(',')
                .map(header => header.trim())
                .filter(header => header.toLowerCase() !== 'id');

            // 3. Parse contacts using your existing parser
            const parsedContacts = this.parseCsv(csv);

            // 4. Update schema version
            const version = await this.updateDatabaseVersion(headers);

            const parseTime = performance.now() - parseStartTime;

            console.log('CSV PARSING COMPLETED');

            
            // console.table({
            //     'Parsing Time': `${parseTime.toFixed(2)} ms`,
            //     'Records Parsed': newContacts.length
            // });

            // -------------------------------
            // INDEXEDDB SAVE BENCHMARK
            // -------------------------------

            const databaseStartTime = performance.now();

            // Replace existing contacts and save refresh metadata atomically.
           // 5. Replace existing contacts in IndexedDB
            await this.transaction(
                'rw',
                this.contacts,
                async () => {
                await this.contacts.clear();
                await this.contacts.bulkAdd(parsedContacts);
                }
            );

            const databaseTime = performance.now() - databaseStartTime;

            console.log('INDEXEDDB SAVE COMPLETED');

            // console.table({
            //     'Database Save Time': `${databaseTime.toFixed(2)} ms`,
            //     'Contacts Saved': newContacts.length
            // });

            // -------------------------------
            // TOTAL REFRESH BENCHMARK
            // -------------------------------

            const totalTime = performance.now() - totalStartTime;

            console.log('CSV TOTAL TIME');

            console.table({
                'Download Time': `${downloadTime.toFixed(2)} ms`,
                'Parsing Time': `${parseTime.toFixed(2)} ms`,
                'Database Save Time': `${databaseTime.toFixed(2)} ms`,
                'Total Refresh Time': `${totalTime.toFixed(2)} ms`,
                'Total Contacts': parsedContacts.length,
                'CSV Size': `${fileSizeKB.toFixed(2)} KB`
            });

            console.log('==========================================');
            return version;

        } catch (error) {

            // Log any download, parsing, or database error.
            console.error('CSV DOWNLOAD / REFRESH FAILED:', error);

            // Propagate the error to the component.
            throw error;
        }
    }

    // Parse CSV text into Contact objects.
    // This parser expects the columns: name, phone.
    private parseCsv(csvText: string): Contact[] {

        const rows = csvText.trim().split(/\r?\n/);

        if (rows.length < 2) {
            return [];
        }

        // Read headers from the first row
        const headers = rows[0].split(',').map(header => header.trim());

        // Ignore the CSV ID column
        const validHeaders = headers.filter(
            header => header.toLowerCase() !== 'id'
        );

        // Parse remaining rows
        const contacts: Contact[] = rows.slice(1).map(row => {

            const values = row.split(',');

            const contact: Contact = {};

            headers.forEach((header, index) => {

                // Ignore ID column
                if (header.toLowerCase() === 'id') {
                    return;
                }

                contact[header] = values[index]?.trim() ?? '';
            });

            return contact;
        });

        // Store dynamic column names for the table
        this.columnNames = validHeaders;

        return contacts;
    }

    // Search both contact names and phone numbers in memory.
    // Measure how long each search takes.
    searchContacts(searchText: string): Contact[] {

        console.log("searchText :", searchText);
         const startTime = performance.now();
        const query = searchText.trim().toLowerCase();

        if (!query) {
            return [];
        }

        const results =  this.cachedContacts.filter(contact => {

            return Object.entries(contact).some(([key, value]) => {

                // Ignore internal IndexedDB ID
                if (key.toLowerCase() === 'id') {
                    return false;
                }

                //for contains search
                // return String(value ?? '')
                //     .toLowerCase()
                //     .includes(query);

                
                //for startswith search
                return String(value ?? '')
                    .toLowerCase()
                    .startsWith(query);

            });

        });

        const endTime = performance.now();
        const searchTime = endTime - startTime;

        console.table([{
            SearchText: query,
            TotalContacts: this.cachedContacts.length,
            MatchedContacts: results.length,
            SearchTimeMs: Number(searchTime.toFixed(3)),
            SearchMode: 'Contains'
        }]);

    return results;
    }

    // Return the number of contacts currently loaded in memory.
    // getContactCount(): number {
    //     return this.cachedContacts.length;
    // }

    // Download the latest CSV and save it to IndexedDB.
    async downloadAndRefreshContacts(csvUrl: string): Promise<number> {
        return await this.downloadAndSaveCsv(csvUrl);
    }

    // Load contacts from IndexedDB into memory.
    async loadContactsIntoMemory(): Promise<Contact[]> {

        console.log('Dexie database name:', this.name);

        this.checkIndexedDBAvailability();

        this.cachedContacts = await this.contacts.toArray();

        console.log(
            'Contacts loaded into memory:',
            this.cachedContacts.length
        );

        return this.cachedContacts;
    }

    private checkIndexedDBAvailability(): void {

        if (typeof indexedDB === 'undefined') {
            throw new Error('IndexedDB is not available in this environment.');
        }
    }




    // ------------------------------------------------
    // Compare CSV headers and upgrade database
    // ------------------------------------------------

private async updateDatabaseVersion(
    newHeaders: string[]
): Promise<number> {

    const previousHeadersRecord =
        await this.metadata.get('csvSchemaHeaders');

    const normalizedHeaders = newHeaders.map(
        header => header.trim().toLowerCase()
    );

    if (!previousHeadersRecord) {
        await this.metadata.put({
            key: 'csvSchemaHeaders',
            value: JSON.stringify(normalizedHeaders)
        });

        return this.backendDB().version;
    }

    const oldHeaders = JSON.parse(
        String(previousHeadersRecord.value)
    ) as string[];

    const columnsChanged =
        JSON.stringify(oldHeaders) !==
        JSON.stringify(normalizedHeaders);

    console.log('-----------------------------');
    console.log('Headers changed:', columnsChanged);
    console.log('Old headers:', oldHeaders);
    console.log('New headers:', normalizedHeaders);
    console.log('Current Dexie version:', this.verno);
    console.log(
        'Current IndexedDB version:',
        this.backendDB().version
    );

    if (!columnsChanged) {
        console.log('No upgrade required');
        return this.backendDB().version;
    }

// Get the actual IndexedDB version, not Dexie's declared version.
const currentIndexedDBVersion = this.backendDB().version;

// Convert the next native version to Dexie's version format.
const nextVersion = (currentIndexedDBVersion + 1) / 10;

console.log('Current Dexie version:', this.verno);
console.log('Current IndexedDB version:', currentIndexedDBVersion);
console.log('Next Dexie version:', nextVersion);

    console.log('Next Dexie version:', nextVersion);

    // Close existing database connection
    this.close();

    // Declare the next database version
    this.version(nextVersion).stores({
        contacts: '++id',
        metadata: 'key'
    });

    // Open the upgraded database
    await this.open();

    console.log('After upgrade - Dexie version:', this.verno);
    console.log(
        'After upgrade - IndexedDB version:',
        this.backendDB().version
    );

    // Save the new headers
    await this.metadata.put({
        key: 'csvSchemaHeaders',
        value: JSON.stringify(normalizedHeaders)
    });

    console.log('-----------------------------');

    return this.backendDB().version;
}

    async checkDatabaseVersion(): Promise<number> {

    await this.open();

    console.log('Database name:', this.name);
    console.log('Actual database version:', this.verno);

    return this.verno;
}

}