
import {
  Component,
  OnInit,
  OnDestroy,
  inject,
  PLATFORM_ID
} from '@angular/core';

import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subject, debounceTime, distinctUntilChanged, takeUntil } from 'rxjs';
import { NativeContactDbService } from '../nativeservices/native-contact-db.service';
import { Contacts } from '../nativeservices/contacts';


@Component({
  selector: 'app-contact-search-native',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './native-contact-search.component.html',
  styleUrl: './native-contact-search.component.css'
})
export class NativeContactSearchComponent implements OnInit, OnDestroy {

  private readonly contactService = inject(NativeContactDbService);
  private readonly platformId = inject(PLATFORM_ID);

  // Replace this with your CSV URL
  readonly CSV_URL = 'https://raw.githubusercontent.com/susmithakundukulam/Test/refs/heads/main/contacts_20000_more.csv';

  contacts: Contacts[] = [];
  filteredContacts: Contacts[] = [];
  headers: string[] = [];

  searchText = '';

  totalContacts = 0;
  searchResults = 0;

  isDownloading = false;
  isLoading = false;

  errorMessage = '';

  private searchSubject = new Subject<string>();
  private destroy$ = new Subject<void>();

  ngOnInit(): void {

    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    this.searchSubject
      .pipe(
        debounceTime(150),
        distinctUntilChanged(),
        takeUntil(this.destroy$)
      )
      .subscribe(query => {
        this.performSearch(query);
      });

    this.loadExistingContacts();
  }

  // Load previously downloaded contacts
  async loadExistingContacts(): Promise<void> {

    try {

      this.isLoading = true;

      this.contacts =
        await this.contactService.loadContactsIntoMemory();

      this.headers =
        await this.contactService.loadHeaders();

      this.totalContacts = this.contacts.length;

      this.filteredContacts = [...this.contacts];

      this.searchResults = this.filteredContacts.length;

    } catch (error) {

      console.error('Contact loading failed:', error);

      this.errorMessage = 'Unable to load contacts from IndexedDB.';

    } finally {

      this.isLoading = false;
    }
  }

  // Download CSV and refresh IndexedDB
  async downloadContacts(): Promise<void> {

    try {

      this.isDownloading = true;
      this.errorMessage = '';

      await this.contactService.downloadAndRefreshContacts(
        this.CSV_URL
      );

      await this.loadExistingContacts();

    } catch (error) {

      console.error('CSV download failed:', error);

      this.errorMessage = 'CSV download failed. Please try again.';

    } finally {

      this.isDownloading = false;
    }
  }

  // Called when search text changes
  onSearchChange(): void {
    this.searchSubject.next(this.searchText);
  }

  // Perform search
  private performSearch(query: string): void {

    this.filteredContacts =
      this.contactService.searchContacts(query);

    this.searchResults = this.filteredContacts.length;
  }

  // Clear search
  clearSearch(): void {

    this.searchText = '';

    this.filteredContacts = [...this.contacts];

    this.searchResults = this.filteredContacts.length;
  }

  // Track rows by IndexedDB ID
  trackByContactId(index: number, contact: Contacts): number {
    return contact.id ?? index;
  }

  ngOnDestroy(): void {

    this.destroy$.next();
    this.destroy$.complete();

    this.searchSubject.complete();
  }
}
