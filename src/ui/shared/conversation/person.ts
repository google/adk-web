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

/** A person in a thread: a prompt chip, an avatar. */
export interface Person {
  id: string;
  name: string;
  email: string;
  role: string;
  /** Initials fallback for avatars. */
  initials: string;
  /** Agent palette color name used for the avatar tile. */
  color: 'blue' | 'purple' | 'orange' | 'teal' | 'pink' | 'green' | 'grey';
  /** Profile photo (a sample stock portrait under public/); initials show without one. */
  photo?: string;
}
