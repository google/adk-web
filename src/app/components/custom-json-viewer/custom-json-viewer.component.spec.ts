/**
 * @license
 * Copyright 2025 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import {ComponentFixture, TestBed} from '@angular/core/testing';

import {MAT_DIALOG_DATA, MatDialogRef} from '@angular/material/dialog';

import {MARKDOWN_COMPONENT} from '../markdown/markdown.component.interface';
import {MockMarkdownComponent} from '../markdown/testing/mock-markdown.component';
import {initTestBed} from '../../testing/utils';
import {CustomJsonViewerComponent, MarkdownPreviewDialogComponent} from './custom-json-viewer.component';

describe('CustomJsonViewerComponent', () => {
  let fixture: ComponentFixture<CustomJsonViewerComponent>;

  beforeEach(() => {
    initTestBed();
    TestBed.configureTestingModule({imports: [CustomJsonViewerComponent]});
    fixture = TestBed.createComponent(CustomJsonViewerComponent);
  });

  it('reveals nested tool results in order and resets for a new response', () => {
    const rows = Array.from({length: 201}, (_, i) => ({id: i}));
    const render = () => {
      fixture.componentRef.setInput('json', {response: {rows}});
      fixture.detectChanges();
    };
    const values = () => fixture.nativeElement.querySelectorAll('.value-number');
    const more = () => fixture.nativeElement.querySelector('button');
    render();
    expect(values().length).toBe(100);
    expect(more().textContent).toContain('101 remaining');
    more().click();
    fixture.detectChanges();
    expect(values().length).toBe(200);
    expect(values()[100].textContent).toBe('100');
    more().click();
    fixture.detectChanges();
    expect(values().length).toBe(201);
    expect(more()).toBeNull();

    fixture.componentRef.setInput('json', {response: {rows: rows.slice(0, 150)}});
    fixture.detectChanges();
    expect(values().length).toBe(100);
  });

  it('shows every item without a button at the page boundary', () => {
    fixture.componentRef.setInput('json', Array.from({length: 100}, (_, i) => i));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.value-number').length).toBe(100);
    expect(fixture.nativeElement.querySelector('button')).toBeNull();
  });
});

describe('MarkdownPreviewDialogComponent', () => {
  it('passes the selected value to the configured Markdown renderer', () => {
    initTestBed();
    TestBed.configureTestingModule({
      imports: [MarkdownPreviewDialogComponent],
      providers: [
        {provide: MatDialogRef, useValue: {}},
        {provide: MAT_DIALOG_DATA, useValue: {key: 'note', value: '**result**'}},
        {provide: MARKDOWN_COMPONENT, useValue: MockMarkdownComponent},
      ],
    });
    const fixture = TestBed.createComponent(MarkdownPreviewDialogComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-markdown').textContent)
        .toContain('**result**');
  });
});
