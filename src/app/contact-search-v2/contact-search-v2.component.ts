import {
    Component,
    OnInit,
    OnDestroy,
    Inject,
    PLATFORM_ID
} from '@angular/core';

import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';

import {
    Subject,
    debounceTime,
    distinctUntilChanged,
    takeUntil
} from 'rxjs';
import { ContactSearchDbService } from '../csv2services/contact-search-db.service';
import { Contact } from '../csv2services/contact';




@Component({
    selector: 'app-contact-search-v2',
    standalone: true,
    imports: [
        CommonModule,
        FormsModule
    ],
    templateUrl: './contact-search-v2.component.html',
    styleUrl: './contact-search-v2.component.css'
})
export class ContactSearchComponent implements OnInit, OnDestroy {
 
    // CSV URL.
    csvUrl =
        'https://raw.githubusercontent.com/susmithakundukulam/Test/refs/heads/main/custom_directory.csv';

    // All contacts loaded from IndexedDB.
    contacts: Contact[] = [];

    // Search results.
    filteredContacts: Contact[] = [];

    // Dynamic CSV column names.
    columnNames: string[] = [];

    searchText = '';

    totalContacts = 0;

    downloading = false;

    loading = true;

    errorMessage = '';

    // Search input stream.
    private searchInput$ = new Subject<string>();

    // Used to clean up subscriptions.
    private destroy$ = new Subject<void>();

    // Prevent older search responses overwriting newer ones.
    private searchRequestId = 0;


    constructor(
        private contactService: ContactSearchDbService,
        @Inject(PLATFORM_ID) private platformId: Object
    ) {}


    // ==================================================
    // COMPONENT INITIALIZATION
    // ==================================================

    ngOnInit(): void {

        // Debounce search input.
        this.searchInput$
            .pipe(
                debounceTime(150),
                distinctUntilChanged(),
                takeUntil(this.destroy$)
            )
            .subscribe(value => {

                this.performSearch(value);
            });

        // IndexedDB is available only in the browser.
        if (isPlatformBrowser(this.platformId)) {

            this.loadExistingContacts();
        }
    }


    // ==================================================
    // LOAD EXISTING CONTACTS
    // ==================================================

    async loadExistingContacts(): Promise<void> {

        try {

            this.loading = true;

            this.contacts =
                await this.contactService.loadExistingContacts();

            this.columnNames =
                this.contactService.columnNames;

            this.totalContacts = this.contacts.length;

        } catch (error) {

            console.error('Contact loading failed:', error);

            this.errorMessage =
                'Unable to load contacts from IndexedDB.';

        } finally {

            this.loading = false;
        }
    }


    // ==================================================
    // DOWNLOAD CONTACTS
    // ==================================================

    async downloadContacts(): Promise<void> {

        if (!this.csvUrl.trim()) {

            this.errorMessage = 'Please enter a CSV URL.';

            return;
        }

        try {

            this.downloading = true;

            this.errorMessage = '';

            console.log('Starting CSV download...');

            await this.contactService.downloadAndRefreshContacts(
                this.csvUrl.trim()
            );

            // Reload contacts after successful download.
            this.contacts =
                await this.contactService.loadExistingContacts();

            // Restore dynamic column names.
            this.columnNames =
                this.contactService.columnNames;

            this.totalContacts = this.contacts.length;

            // Reset previous search.
            this.searchText = '';
            this.filteredContacts = [];

            console.log('Contacts downloaded and indexed successfully.');

        } catch (error) {

            console.error('CSV download failed:', error);

            this.errorMessage =
                'CSV download or indexing failed. Please check the URL.';

        } finally {

            this.downloading = false;
        }
    }


    // ==================================================
    // SEARCH
    // ==================================================

    onSearchChange(value: string): void {

        this.searchText = value;

        // Invalidate any previous pending search immediately.
        this.searchRequestId++;

        this.searchInput$.next(value);
    }


    async performSearch(value: string): Promise<void> {

        const requestId = ++this.searchRequestId;

        if (!value.trim()) {

            this.filteredContacts = [];

            return;
        }

        try {

            const results =
                await this.contactService.searchContacts(value);

            // Ignore stale search responses.
            if (requestId !== this.searchRequestId) {
                return;
            }

            this.filteredContacts = results;

        } catch (error) {

            console.error('Search failed:', error);

            this.filteredContacts = [];
        }
    }


    // ==================================================
    // CLEAR SEARCH
    // ==================================================

    clearSearch(): void {

        this.searchText = '';

        // Invalidate any pending search.
        this.searchRequestId++;

        this.filteredContacts = [];

        this.searchInput$.next('');
    }


    // ==================================================
    // COMPONENT CLEANUP
    // ==================================================

    ngOnDestroy(): void {

        this.destroy$.next();
        this.destroy$.complete();

        this.searchInput$.complete();
    }

    trackByContactId(index: number, contact: Contact): number {
  return contact.id ?? index;
}

}