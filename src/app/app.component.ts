import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';


import { soundex } from 'soundex-code'
import { TableModule } from 'primeng/table';
import { InputTextModule } from 'primeng/inputtext';
import { FilterService } from 'primeng/api';
import { CsvServiceService } from './csv-service.service';
import { CsvComponent } from './csv/csv.component';
import { PhoneticsearchComponent } from './phoneticsearch/phoneticsearch.component';
import { ContactSearchComponent as ContactSearchComponentv1} from './contact-search/contact-search.component';
import { ContactSearchComponent as ContactSearchComponentv2 } from './contact-search-v2/contact-search-v2.component';
import { NativeContactSearchComponent } from './native-contact-search/native-contact-search.component';

@Component({
  selector: 'app-root',
  standalone: true,
  templateUrl: './app.component.html', 
  imports:[CommonModule, FormsModule, TableModule, 
    InputTextModule, CsvComponent, 
    PhoneticsearchComponent, ContactSearchComponentv1,
   ContactSearchComponentv2, NativeContactSearchComponent],
  styleUrls: ['./app.component.css']
})
export class AppComponent implements OnInit{
  title = 'angular-tour-of-heroes';


  ngOnInit() {}


}
