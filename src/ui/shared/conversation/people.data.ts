// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// People in the sample scenario (fictional Northwind employees; emails on the
// reserved northwind.example domain). Sample data rendered through variables.
import type { Person } from './person.ts';

const PEOPLE: Person[] = [
  {
    id: 'priya',
    name: 'Priya Raman',
    email: 'priya.raman@northwind.example',
    role: 'Senior product manager, Network operations',
    initials: 'PR',
    color: 'purple',
  },
  {
    id: 'marcus',
    name: 'Marcus Chen',
    email: 'marcus.chen@northwind.example',
    role: 'VP, regional operations',
    initials: 'MC',
    color: 'blue',
  },
  {
    id: 'alex',
    name: 'Alex Rivera',
    email: 'alex.rivera@northwind.example',
    role: 'Enterprise AI architect, Platform engineering',
    initials: 'AR',
    color: 'teal',
  },
  {
    id: 'dana',
    name: 'Dana Okafor',
    email: 'dana.okafor@northwind.example',
    role: 'Hub manager, Phoenix Hub',
    initials: 'DO',
    color: 'orange',
  },
  {
    id: 'sofia',
    name: 'Sofia Martinez',
    email: 'sofia.martinez@northwind.example',
    role: 'Regional manager, West',
    initials: 'SM',
    color: 'pink',
  },
  {
    id: 'james',
    name: 'James Whitfield',
    email: 'james.whitfield@northwind.example',
    role: 'Regional manager, Northeast',
    initials: 'JW',
    color: 'green',
  },
  {
    id: 'aisha',
    name: 'Aisha Karim',
    email: 'aisha.karim@northwind.example',
    role: 'Regional manager, Midwest',
    initials: 'AK',
    color: 'orange',
  },
  {
    id: 'regional-managers',
    name: 'Regional managers',
    email: 'regional-managers@northwind.example',
    role: 'Team group (42 members)',
    initials: 'RM',
    color: 'grey',
  },
];

export function getPerson(id: string): Person | undefined {
  return PEOPLE.find((p) => p.id === id);
}
