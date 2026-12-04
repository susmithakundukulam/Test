import { ComponentFixture, TestBed } from '@angular/core/testing';

import { NativeContactSearchComponent } from './native-contact-search.component';

describe('NativeContactSearchComponent', () => {
  let component: NativeContactSearchComponent;
  let fixture: ComponentFixture<NativeContactSearchComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NativeContactSearchComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(NativeContactSearchComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
