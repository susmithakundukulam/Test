import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ContactSearchV2Component } from './contact-search-v2.component';

describe('ContactSearchV2Component', () => {
  let component: ContactSearchV2Component;
  let fixture: ComponentFixture<ContactSearchV2Component>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ContactSearchV2Component]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ContactSearchV2Component);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
