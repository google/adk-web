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

export {
  buildDataSourceDescriptors,
  extensionIdFromDataSource,
  findDataSourceDescriptor,
  findDataSourceMeasure,
  getRegisteredDataSourceProviders,
  hasCustomDataSourceProvider,
  isExtensionDataSource,
  isQueryBackedDataSource,
  normalizeDataSourceId,
  registerDataSourceProvider,
  resolveQueryWithProviders,
  type DataSourceProvider,
  type DataSourceProviderContext,
  type DataSourceQueryContext,
  type DataSourceResolveResult,
} from './registry.ts';
export {
  DEFAULT_BREAKDOWN_LIMIT,
  buildLoadingReading,
  buildOpenSourceQueryBatches,
  buildUnmeasuredReading,
  formatDimensionLabel,
  formatSourceMeasureValue,
  isAdditiveMeasure,
  normalizeCoreSourceId,
  projectSourceQueryReading,
  resolveHubQueryTarget,
  sourceQueryBatchKey,
  type HubQueryTarget,
  type OpenSourceQueryBatch,
} from './openSources.ts';
export {
  SWR_MAX_ENTRIES,
  SWR_STORAGE_KEY,
  SWR_TTL_MS,
  clearSwrCache,
  getSwrReadings,
  queryReadingKey,
  setSwrReadings,
} from './swrCache.ts';
export {
  useSurfaceDataBinding,
} from './useSurfaceDataBinding.ts';
export {
  prefetchSurfaceSources,
  prefetchViewCardsSources,
} from './prefetchSurface.ts';
