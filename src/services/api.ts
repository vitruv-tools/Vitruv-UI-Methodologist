import { AuthService } from './auth';
import type { MetaModelGroup } from '../utils/metaModelGroups';
import { FlowData } from '../types/flow';
import { ApiResponse, Vsum, VsumDetails, VsumMetaModelRef } from '../types/vsum';
import { config } from '../config/environment';
import type {
  VsumBuildResponse,
  VsumValidationResponse,
  VsumVersionContentResponse,
  VsumVersionResponse,
} from '../types/vsumBuild';

class ApiService {
  private readonly baseURL = config.apiBaseUrl;

  /**
   * Parse backend error payload safely
   */
  private parseErrorPayload(errorText: string): Record<string, any> {
    if (!errorText) return {};
    try {
      const parsed = JSON.parse(errorText);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  /**
   * Extract error message from response text
   */
  private extractErrorMessage(errorText: string): string {
    try {
      const parsed = JSON.parse(errorText);
      return parsed?.message || parsed?.error || errorText;
    } catch {
      return errorText;
    }
  }

  /**
   * Build an Error that keeps backend payload on response.data
   */
  private createApiError(errorText: string, fallbackMessage: string, status?: number): Error & { status?: number; response?: { status?: number; data: any } } {
    const parsed = this.parseErrorPayload(errorText);
    const message =
      (typeof parsed?.message === 'string' && parsed.message) ||
      (typeof parsed?.error === 'string' && parsed.error) ||
      this.extractErrorMessage(errorText) ||
      fallbackMessage;

    const err = new Error(message) as Error & { status?: number; response?: { status?: number; data: any } };
    err.status = status;
    err.response = {
      status,
      data: Object.keys(parsed).length > 0
        ? parsed
        : {
          error: fallbackMessage,
          message: message || fallbackMessage,
        },
    };
    return err;
  }

  /**
   * Ensure a successful download response is a ZIP blob (not JSON error text).
   */
  private async parseArtifactBlob(response: Response, label: string = 'Artifact'): Promise<Blob> {
    const contentType = response.headers.get('Content-Type')?.toLowerCase() ?? '';
    if (contentType.includes('json')) {
      const errorText = await response.text();
      throw this.createApiError(errorText, `${label} download failed`);
    }

    const blob = await response.blob();

    if (blob.type?.toLowerCase().includes('json')) {
      throw this.createApiError(await blob.text(), `${label} download failed`);
    }

    if (!blob.size) {
      throw this.createApiError('', `${label} download returned an empty file`);
    }

    const header = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    if (header[0] !== 0x50 || header[1] !== 0x4b) {
      const preview = await blob.slice(0, 512).text();
      throw this.createApiError(preview, `${label} download did not return a valid ZIP file`);
    }

    return blob;
  }

  /**
   * Fetch a ZIP blob from an authenticated vSUM build endpoint, retrying once
   * on a 401 after a token refresh.
   */
  private async downloadVsumZip(path: string, label: string): Promise<Blob> {
    const token = await AuthService.ensureValidToken();

    if (!token) {
      throw new Error('No valid authentication token available');
    }

    const url = `${this.baseURL}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/zip, application/octet-stream, */*',
    };

    let response = await fetch(url, {
      method: 'GET',
      headers,
    });

    if (response.status === 401) {
      try {
        await AuthService.refreshToken();
      } catch {
        console.error(`Token refresh failed during ${label.toLowerCase()} download`);
      }

      const newToken = await AuthService.ensureValidToken();
      if (newToken) {
        response = await fetch(url, {
          method: 'GET',
          headers: {
            ...headers,
            Authorization: `Bearer ${newToken}`,
          },
        });
      }
    }

    if (!response.ok) {
      const errorText = await this.getResponseText(response);
      console.error(`${label} download failed`, { status: response.status });
      throw this.createApiError(errorText, `${label} download failed`);
    }

    return this.parseArtifactBlob(response, label);
  }

  /**
   * Safely read response text
   */
  private async getResponseText(response: Response): Promise<string> {
    try {
      return await response.text();
    } catch {
      return '';
    }
  }

  /**
   * Handle failed response by logging and throwing
   */
  private async handleFailedResponse(
    response: Response,
    url: string,
    method: string,
    context: string
  ): Promise<never> {
    const errorText = await this.getResponseText(response);
    console.error(context, { status: response.status });
    throw this.createApiError(errorText, `${method} ${url} failed`, response.status);
  }

  /**
   * Attempt to retry request with refreshed token
   */
  private async retryWithRefreshedToken<T>(
    url: string,
    options: RequestInit,
    headers: Record<string, string>
  ): Promise<T | null> {
    try {
      await AuthService.refreshToken();
      const newToken = await AuthService.ensureValidToken();
      if (!newToken) {
        return null;
      }

      const retryResponse = await fetch(url, {
        ...options,
        headers: {
          ...headers,
          'Authorization': `Bearer ${newToken}`,
        },
      });

      if (!retryResponse.ok) {
        await this.handleFailedResponse(retryResponse, url, options.method || 'GET', 'Request failed after token refresh');
      }

      return await retryResponse.json();
    } catch {
      console.error('Token refresh failed during request');
      return null;
    }
  }

  /**
   * Make an authenticated API request with automatic token refresh
   */
  async authenticatedRequest<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const token = await AuthService.ensureValidToken();

    if (!token) {
      throw new Error('No valid authentication token available');
    }

    const url = `${this.baseURL}${endpoint}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...(options.headers as Record<string, string>),
    };

    const response = await fetch(url, {
      ...options,
      headers,
    });

    if (response.ok) {
      // 204 No Content or empty body (common for DELETE) — skip JSON parsing
      if (response.status === 204) return null as T;
      const text = await response.text();
      return text ? JSON.parse(text) as T : null as T;
    }

    if (response.status === 401) {
      const retryResult = await this.retryWithRefreshedToken<T>(url, options, headers);
      if (retryResult !== null) {
        return retryResult;
      }
    }

    return this.handleFailedResponse(response, url, options.method || 'GET', 'Request failed');
  }

  /**
   * Get currently authenticated user info
   */
  async getUserInfo(): Promise<{ data: { id: number; email: string; firstName: string; lastName: string; emailVerified?: boolean; verified?: boolean }; message: string | null }> {
    return this.authenticatedRequest('/api/v1/users');
  }

  /**
   * Update user name — PUT /api/v1/users/{id}
   */
  async updateUserName(userId: string, firstName: string, lastName: string): Promise<{ message: string }> {
    return this.authenticatedRequest(`/api/v1/users/${userId}`, {
      method: 'PUT',
      body: JSON.stringify({ firstName, lastName }),
    });
  }

  /**
   * Deploy a flow
   */
  async deployFlow(flowData: FlowData): Promise<{ success: boolean; message: string }> {
    return this.authenticatedRequest('/api/v1/flows/deploy', {
      method: 'POST',
      body: JSON.stringify(flowData),
    });
  }

  /**
   * Save a flow
   */
  async saveFlow(flowData: FlowData, flowId?: string): Promise<{ id: string; success: boolean }> {
    const endpoint = flowId ? `/api/v1/flows/${flowId}` : '/api/v1/flows';
    const method = flowId ? 'PUT' : 'POST';

    return this.authenticatedRequest(endpoint, {
      method,
      body: JSON.stringify(flowData),
    });
  }

  /**
   * Load a flow by ID
   */
  async loadFlow(flowId: string): Promise<FlowData> {
    return this.authenticatedRequest(`/api/v1/flows/${flowId}`);
  }

  /**
   * List all flows
   */
  async listFlows(): Promise<{ id: string; name: string; createdAt: string }[]> {
    return this.authenticatedRequest('/api/v1/flows');
  }

  /**
   * Delete a flow
   */
  async deleteFlow(flowId: string): Promise<{ success: boolean }> {
    return this.authenticatedRequest(`/api/v1/flows/${flowId}`, {
      method: 'DELETE',
    });
  }

  /**
   * Get a file by ID - returns file content directly as text
   */
  async getFile(id: number | string): Promise<string> {
    const token = await AuthService.ensureValidToken();

    if (!token) {
      throw new Error('No valid authentication token available');
    }

    const url = `${this.baseURL}/api/files/${id}`;
    const headers = {
      'Authorization': `Bearer ${token}`,
    };

    const response = await fetch(url, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      if (response.status === 401) {
        try {
          await AuthService.refreshToken();
          const newToken = await AuthService.ensureValidToken();
          if (newToken) {
            const retryResponse = await fetch(url, {
              method: 'GET',
              headers: {
                'Authorization': `Bearer ${newToken}`,
              },
            });

            if (!retryResponse.ok) {
              throw new Error(`Failed to fetch file: ${retryResponse.statusText}`);
            }

            return await retryResponse.text();
          }
        } catch {
          console.error('Token refresh failed during file fetch');
        }
      }
      throw new Error(`Failed to fetch file: ${response.statusText}`);
    }

    return await response.text();
  }

  /**
   * Upload a file with type parameter
   */
  /**
   * Handle failed upload response by logging and throwing
   */
  private async handleFailedUpload(
    response: Response,
    url: string,
    type: string,
    context: string
  ): Promise<never> {
    const errorText = await this.getResponseText(response);
    console.error(context, { status: response.status });
    throw new Error(this.extractErrorMessage(errorText));
  }

  /**
   * Attempt to retry upload with refreshed token
   */
  private async retryUploadWithRefreshedToken(
    url: string,
    formData: FormData,
    type: string
  ): Promise<{ data: string; message: string } | null> {
    try {
      await AuthService.refreshToken();
      const newToken = await AuthService.ensureValidToken();
      if (!newToken) {
        return null;
      }

      const retryResponse = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${newToken}`,
        },
        body: formData,
      });

      if (!retryResponse.ok) {
        await this.handleFailedUpload(retryResponse, url, type, 'Upload failed after token refresh');
      }

      return await retryResponse.json();
    } catch {
      console.error('Token refresh failed during upload');
      return null;
    }
  }

  async uploadFile(file: File, type: 'ECORE' | 'GEN_MODEL' | 'REACTION' | 'NEO_JOIN'): Promise<{ data: string; message: string }> {
    const token = await AuthService.ensureValidToken();

    if (!token) {
      throw new Error('No valid authentication token available');
    }

    const formData = new FormData();
    formData.append('file', file);

    const url = `${this.baseURL}/api/upload/type=${type}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: formData,
    });

    if (response.ok) {
      return await response.json();
    }

    if (response.status === 401) {
      const retryResult = await this.retryUploadWithRefreshedToken(url, formData, type);
      if (retryResult !== null) {
        return retryResult;
      }
    }

    return this.handleFailedUpload(response, url, type, 'Upload failed');
  }

  /**
   * Create a meta model.
   * Backend expects a JSON body: { name, version, description, domain, keyword, ecoreFileId }.
   * `version` is a non-blank free-form string (no semver check). Omit it and the backend stores `"1.0"`.
   * The create response has no id; reload the list to show the new row. Version cannot be changed later.
   */
  async createMetaModel(data: {
    name: string;
    version?: string;
    description: string;
    domain: string;
    keyword: string[];
    ecoreFileId: number;
  }): Promise<{ data: any; message: string }> {
    const body = {
      ...data,
    };
    return this.authenticatedRequest('/api/v1/meta-models', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /**
   * Get all meta models
   */
  async getMetaModels(): Promise<{ data: any[]; message: string }> {
    return this.authenticatedRequest('/api/v1/meta-models');
  }

  /**
   * Find meta models with filters
   */
  async findMetaModels(filters: {
    name?: string;
    description?: string;
    domain?: string;
    keyword?: string[];
    ecoreFileId?: number;
    createdFrom?: string;
    createdTo?: string;
    pageNumber?: number;
    pageSize?: number;
    ownedByUser?: boolean;
  }): Promise<{ data: any[]; message: string }> {
    const { pageNumber = 0, pageSize = 50, ...filterBody } = filters;

    const queryParams = new URLSearchParams({
      pageNumber: pageNumber.toString(),
      pageSize: pageSize.toString(),
    });

    const endpoint = `/api/v1/meta-models/find-all?${queryParams.toString()}`;

    const result = await this.authenticatedRequest<{ data: unknown; message?: string }>(endpoint, {
      method: 'POST',
      body: JSON.stringify(filterBody),
    });

    let data: any[] = [];
    if (Array.isArray(result?.data)) {
      data = result.data;
    } else if (result?.data && typeof result.data === 'object' && Array.isArray((result.data as { content?: unknown[] }).content)) {
      data = (result.data as { content: any[] }).content;
    }

    return { data, message: result?.message ?? '' };
  }

  /**
   * Resolves the library meta models a library meta model depends on through the references of its
   * Ecore file, transitively. With a VSUM id, meta models the VSUM already contains are preferred
   * and marked with `inVsum`.
   */
  async findMetaModelDependencies(
    metaModelId: number,
    vsumId?: number,
  ): Promise<{ data: MetaModelDependencyResponse; message?: string }> {
    const query = vsumId == null ? '' : `?${new URLSearchParams({ vsumId: String(vsumId) }).toString()}`;
    return this.authenticatedRequest(`/api/v1/meta-models/${metaModelId}/dependencies${query}`);
  }

  /**
   * Get a specific meta model by ID
   */
  async getMetaModel(id: string): Promise<{ data: any; message: string }> {
    return this.authenticatedRequest(`/api/v1/meta-models/${id}`);
  }

  /**
   * Update a meta model
   */
  async updateMetaModel(id: string, data: {
    name?: string;
    description?: string;
    domain?: string;
    keyword?: string[];
    ecoreFileId?: number;
  }): Promise<{ data: any; message: string }> {
    return this.authenticatedRequest(`/api/v1/meta-models/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  /**
   * Delete a meta model
   */
  async deleteMetaModel(id: string): Promise<{ data: any; message: string }> {
    return this.authenticatedRequest(`/api/v1/meta-models/${id}`, {
      method: 'DELETE',
    });
  }

  /**
   * Delete a file by ID
   */
  async deleteFile(id: number): Promise<{ data: any; message: string }> {
    return this.authenticatedRequest(`/api/v1/files/${id}`, {
      method: 'DELETE',
    });
  }

  /**
   * vSUMS: Get all
   */
  async getVsumsPaginated(
    name: string = '',
    pageNumber: number = 0,
    pageSize: number = 10
  ): Promise<ApiResponse<Vsum[]>> {
    const query = new URLSearchParams({
      name,
      pageNumber: pageNumber.toString(),
      pageSize: pageSize.toString(),
    });
    return this.authenticatedRequest(`/api/v1/vsums/find-all?${query.toString()}`);
  }

  /**
   * vSUMS: Get all removed (trash)
   */
  async getRemovedVsumsPaginated(
    pageNumber: number = 0,
    pageSize: number = 50
  ): Promise<ApiResponse<Vsum[]>> {
    const query = new URLSearchParams({
      pageNumber: pageNumber.toString(),
      pageSize: pageSize.toString(),
    });
    return this.authenticatedRequest(`/api/v1/vsums/find-all-removed?${query.toString()}`);
  }

  /**
   * vSUMS: Download the project as ZIP file
   * GET /api/v1/vsums/{id}/project
   * Returns a ZIP file blob containing the project laid out like the Methodologist Template,
   * which the user builds with `mvn clean verify`
   */
  async downloadVsumProject(id: number | string): Promise<Blob> {
    return this.downloadVsumZip(`/api/v1/vsums/${id}/project`, 'Project');
  }

  /**
   * vSUMS: Download the runnable VSUM jar of an already finished build (a published version).
   * GET /api/v1/vsums/{id}/builds/{buildId}/artifact
   * Does not start a build.
   */
  async downloadVsumJar(id: number | string, buildId: number | string): Promise<Blob> {
    return this.downloadVsumZip(`/api/v1/vsums/${id}/builds/${buildId}/artifact`, 'Runnable JAR');
  }

  /**
   * vSUMS: Publish the working copy: builds it and, if the build succeeds, makes it the next version
   * POST /api/v1/vsums/{id}/publish
   * Returns the build to poll; answers 409 while another publish is running.
   */
  async publishVsum(id: number | string): Promise<ApiResponse<VsumBuildResponse>> {
    return this.authenticatedRequest(`/api/v1/vsums/${id}/publish`, { method: 'POST' });
  }

  /**
   * vSUMS: Latest published version, or null when nothing was published yet (404)
   * GET /api/v1/vsums/{id}/versions/latest
   */
  async getLatestVsumVersion(id: number | string): Promise<VsumVersionResponse | null> {
    try {
      const res = await this.authenticatedRequest<ApiResponse<VsumVersionResponse | null>>(
        `/api/v1/vsums/${id}/versions/latest`,
      );
      const version = res?.data;
      return version?.buildId == null || version.number == null ? null : version;
    } catch (error) {
      if ((error as { status?: number } | null)?.status === 404) return null;
      throw error;
    }
  }

  /**
   * vSUMS: What the latest published version looks like on the canvas, or null when there is
   * nothing to show (404: nothing published, or published before the content was stored)
   * GET /api/v1/vsums/{id}/versions/latest/content
   */
  async getLatestVsumVersionContent(id: number | string): Promise<VsumVersionContentResponse | null> {
    try {
      const res = await this.authenticatedRequest<ApiResponse<VsumVersionContentResponse>>(
        `/api/v1/vsums/${id}/versions/latest/content`,
      );
      return res?.data ?? null;
    } catch (error) {
      if ((error as { status?: number } | null)?.status === 404) return null;
      throw error;
    }
  }

  /**
   * vSUMS: Start an asynchronous build (or reuse an up-to-date / running one)
   * POST /api/v1/vsums/{id}/builds
   */
  async requestVsumBuild(
    id: number | string,
    force: boolean = false,
  ): Promise<ApiResponse<VsumBuildResponse>> {
    const query = force ? '?force=true' : '';
    return this.authenticatedRequest(`/api/v1/vsums/${id}/builds${query}`, {
      method: 'POST',
    });
  }

  /**
   * vSUMS: Current state of one asynchronous build; failed builds carry `errorCode` and `problems`
   * GET /api/v1/vsums/{id}/builds/{buildId}
   */
  async getVsumBuild(
    id: number | string,
    buildId: number | string,
  ): Promise<ApiResponse<VsumBuildResponse>> {
    return this.authenticatedRequest(`/api/v1/vsums/${id}/builds/${buildId}`);
  }

  /**
   * vSUMS: Result of the validation the backend runs after each save
   * GET /api/v1/vsums/{id}/validation
   */
  async getVsumValidation(id: number | string): Promise<ApiResponse<VsumValidationResponse>> {
    return this.authenticatedRequest(`/api/v1/vsums/${id}/validation`);
  }

  /**
   * vSUMS: Download the easy deploy package of an already finished build (a published version)
   * GET /api/v1/vsums/{id}/builds/{buildId}/bundle
   * Returns a ZIP file blob containing a JAR, documentation, and scripts. Does not start a build.
   */
  async downloadVsumBundle(id: number | string, buildId: number | string): Promise<Blob> {
    return this.downloadVsumZip(`/api/v1/vsums/${id}/builds/${buildId}/bundle`, 'Easy deploy package');
  }

  /**
   * vSUMS: Create
   */
  async createVsum(data: { name: string; description?: string }): Promise<ApiResponse<Vsum>> {
    return this.authenticatedRequest('/api/v1/vsums', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /**
   * vSUMS: Update name and meta model links
   */
  async updateVsumSyncChanges(
    id: number | string,
    data: VsumSyncChangesPutRequest
  ): Promise<ApiResponse<any>> {
    return this.authenticatedRequest(`/api/v1/vsums/${id}/sync-changes`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // inside ApiService class
  async renameVsum(id: number | string, data: { name: string }): Promise<ApiResponse<any>> {
    return this.authenticatedRequest(`/api/v1/vsums/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  /**
   * Renames a meta model only within one project. `metaModelId` is the model-library/source ID,
   * not the ID of a cloned project record.
   */
  async renameVsumMetaModel(
    vsumId: number | string,
    metaModelId: number | string,
    data: { name: string },
  ): Promise<ApiResponse<void>> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/meta-models/${metaModelId}/name`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  /**
   * Replaces the meta model groups of a project's canvas, which the backend keeps in its layout.
   * Sent whenever the user changes a group, so groups don't wait for the next save.
   */
  async updateVsumMetaModelGroups(
    vsumId: number | string,
    metaModelGroups: MetaModelGroup[],
  ): Promise<ApiResponse<void>> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/meta-model-groups`, {
      method: 'PUT',
      body: JSON.stringify({ metaModelGroups }),
    });
  }

  /**
   * vSUMS: Replace the ecore of the project's copy of a meta model.
   * `metaModelId` is the library id (`sourceId`); the library original is not modified.
   */
  async updateVsumMetaModelEcore(
    vsumId: number | string,
    metaModelId: number | string,
    data: { ecore: string },
  ): Promise<ApiResponse<void>> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/meta-models/${metaModelId}/ecore`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  /**
   * vSUMS: Sync changes with relationship data
   */
  async syncVsumChanges(
    id: number | string,
    data: VsumSyncChangesPutRequest,
  ): Promise<ApiResponse<any>> {
    return this.updateVsumSyncChanges(id, data);
  }

  /**
   * vSUMS: Get details
   */
  async getVsumDetails(id: number | string): Promise<ApiResponse<VsumDetails>> {
    return this.authenticatedRequest(`/api/v1/vsums/${id}/details`);
  }

  /**
   * vSUMS: Get by id
   */
  async getVsum(id: number | string): Promise<ApiResponse<Vsum>> {
    return this.authenticatedRequest(`/api/v1/vsums/${id}`);
  }

  /**
   * vSUMS: Version history for a non-deleted VSUM
   * GET /api/v1/vsum-histories/find-all/vsumId={vsumId}
   */
  async getVsumVersions(vsumId: number | string): Promise<ApiResponse<Array<{ id: number; createdAt: string }>>> {
    return this.authenticatedRequest(`/api/v1/vsum-histories/find-all/vsumId=${vsumId}`);
  }

  /**
   * vSUMS: Delete
   */
  async deleteVsum(id: number | string): Promise<ApiResponse<Record<string, never>>> {
    return this.authenticatedRequest(`/api/v1/vsums/${id}`, {
      method: 'DELETE',
    });
  }

  /**
   * vSUMS: Recover a previously removed VSUM
   */
  async recoverVsum(id: number | string): Promise<ApiResponse<Record<string, never>>> {
    return this.authenticatedRequest(`/api/v1/vsums/${id}/recovery`, {
      method: 'PUT',
    });
  }

  /**
   * vSUMS: Permanently delete a VSUM that is in the trash (cannot be undone)
   * DELETE /api/v1/vsums/{id}/permanent
   */
  async deleteVsumPermanently(id: number | string): Promise<ApiResponse<Record<string, never>>> {
    return this.authenticatedRequest(`/api/v1/vsums/${id}/permanent`, {
      method: 'DELETE',
    });
  }

  /**
   * vSUMS: Restore to a specific version
   * PUT /api/v1/vsums/{id}/recovery
   */
  async restoreVsumVersion(vsumId: number | string, versionId: number | string): Promise<ApiResponse<Record<string, never>>> {
    return this.authenticatedRequest(`/api/v1/vsums/${versionId}/recovery`, {
      method: 'PUT',
    });
  }

  /**
   * VSUM USERS: Fetch members of a VSUM
   * GET /v1/vsum-users/vsumId={vsumId}
   */
  async getVsumMembers(vsumId: number | string): Promise<ApiResponse<VsumUserResponse[]>> {
    return this.authenticatedRequest(`/api/v1/vsum-users/vsumId=${vsumId}`);
  }

  /**
   * VSUM USERS: Add member to a VSUM
   * POST /v1/vsum-users/add-member
   * body: { vsumId, userId }
   */
  async addVsumMember(vsumId: number | string, payload: { userId: number }): Promise<ApiResponse<null[]>> {
    const body: VsumUserPostRequest = {
      vsumId: Number(vsumId),
      userId: payload.userId,
    };
    return this.authenticatedRequest('/api/v1/vsum-users/add-member', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /**
   * VSUM USERS: Remove member (by vsum-user row id)
   * DELETE /v1/vsum-users/{id}/remove-member
   */
  async removeVsumMember(id: number | string): Promise<ApiResponse<null>> {
    return this.authenticatedRequest(`/api/v1/vsum-users/${id}/remove-member`, {
      method: 'DELETE',
    });
  }

  /**
   * VSUM USERS: Invite a viewer by email (read-only access)
   * POST /api/v1/vsum-users/invite
   * body: { vsumId, email }
   */
  async inviteVsumViewer(
    vsumId: number | string,
    payload: { email: string },
  ): Promise<ApiResponse<Record<string, never>>> {
    const body: VsumUserInviteRequest = {
      vsumId: Number(vsumId),
      email: payload.email.trim(),
    };
    return this.authenticatedRequest('/api/v1/vsum-users/invite', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /**
   * USERS: Search people to add (🔧 adjust this to your real endpoint)
   * Examples:
   *   GET  /api/v1/users/search?q=...&limit=10
   *   POST /api/v1/users/search { q, limit }
   */
  async searchUsers(params: { pageNumber?: number; pageSize?: number })
    : Promise<ApiResponse<UserSearchItem[]>> {
    const pageNumber = params.pageNumber ?? 0;
    const pageSize = params.pageSize ?? 50;
    return this.authenticatedRequest(`/api/v1/users/search?pageNumber=${pageNumber}&pageSize=${pageSize}`);
  }

  private async updateUploadedFile(
    fileId: number | string,
    file: File,
    endpointSuffix: 'update-reaction' | 'update-ecore' | 'update-neojoin',
    logLabel: string,
  ): Promise<{ data: string; message: string }> {
    const token = await AuthService.ensureValidToken();

    if (!token) {
      throw new Error('No valid authentication token available');
    }

    const formData = new FormData();
    formData.append('file', file);

    const url = `${this.baseURL}/api/upload/${fileId}/${endpointSuffix}`;

    const doRequest = async (authHeader: string) => {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': authHeader,
        },
        body: formData,
      });

      if (!response.ok) {
        let errorText = '';
        try {
          errorText = await response.text();
        } catch { /* ignore */ }
        let errorMessage = errorText;
        try {
          const parsed = JSON.parse(errorText);
          errorMessage = parsed?.message || parsed?.error || errorText;
        } catch { /* ignore */ }

        console.error(`${logLabel} failed`, { status: response.status });

        const err = new Error(errorMessage || `Request failed with status ${response.status}`) as Error & { status?: number };
        err.status = response.status;
        throw err;
      }

      return await response.json() as { data: string; message: string };
    };

    try {
      return await doRequest(`Bearer ${token}`);
    } catch (err: unknown) {
      if (err instanceof Error && /401/.test(err.message)) {
        try {
          await AuthService.refreshToken();
          const newToken = await AuthService.ensureValidToken();
          if (newToken) {
            return await doRequest(`Bearer ${newToken}`);
          }
        } catch {
          console.error(`Token refresh failed during ${logLabel}`);
        }
      }
      throw err;
    }
  }

  async updateReactionFile(
    fileId: number | string,
    file: File,
  ): Promise<{ data: string; message: string }> {
    return this.updateUploadedFile(fileId, file, 'update-reaction', 'Update reaction file');
  }

  async updateNeoJoinFile(
    fileId: number | string,
    file: File,
  ): Promise<{ data: string; message: string }> {
    return this.updateUploadedFile(fileId, file, 'update-neojoin', 'Update NeoJoin file');
  }

  async updateEcoreFile(
    fileId: number | string,
    file: File,
  ): Promise<{ data: string; message: string }> {
    return this.updateUploadedFile(fileId, file, 'update-ecore', 'Update ecore file');
  }

  // Removed unused getBaseURL and setBaseURL helpers

  // ── Constraint Rule Sets ──────────────────────────────────────────────────

  getRuleSets(vsumId: number): Promise<RuleSetResponse[]> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/rule-sets`);
  }

  createRuleSet(vsumId: number, body: RuleSetPostRequest): Promise<RuleSetResponse> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/rule-sets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  updateRuleSet(vsumId: number, ruleSetId: number, body: RuleSetPutRequest): Promise<RuleSetResponse> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/rule-sets/${ruleSetId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  deleteRuleSet(vsumId: number, ruleSetId: number): Promise<void> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/rule-sets/${ruleSetId}`, {
      method: 'DELETE',
    });
  }

  // ── Change scenarios ──────────────────────────────────────────────────────

  /** The change scenarios of a VSUM, oldest first. */
  getScenarios(vsumId: number): Promise<ScenarioResponse[]> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/scenarios`);
  }

  createScenario(vsumId: number, body: ScenarioRequest): Promise<ScenarioResponse> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/scenarios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  /** Replaces the name and all steps of a scenario. */
  updateScenario(vsumId: number, scenarioId: number, body: ScenarioRequest): Promise<ScenarioResponse> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/scenarios/${scenarioId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  deleteScenario(vsumId: number, scenarioId: number): Promise<void> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/scenarios/${scenarioId}`, {
      method: 'DELETE',
    });
  }

  // ── Utility methods ───────────────────────────────────────────────────────────────

  getUtilityMethods(vsumId: number): Promise<UtilityMethodResponse[]> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/utility-methods`);
  }

  createUtilityMethod(vsumId: number, body: UtilityMethodRequest): Promise<UtilityMethodResponse> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/utility-methods`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  updateUtilityMethod(vsumId: number, utilityMethodId: number, body: UtilityMethodRequest): Promise<UtilityMethodResponse> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/utility-methods/${utilityMethodId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  deleteUtilityMethod(vsumId: number, utilityMethodId: number): Promise<void> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/utility-methods/${utilityMethodId}`, {
      method: 'DELETE',
    });
  }

  /** Translates an unsaved utility method; problems are part of the response. */
  previewUtilityMethod(vsumId: number, body: UtilityMethodRequest, utilityMethodId?: number): Promise<UtilityMethodPreviewResponse> {
    const query = utilityMethodId === undefined ? '' : `?utilityMethodId=${utilityMethodId}`;
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/utility-methods/preview${query}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  checkUtilityMethodName(vsumId: number, name: string, utilityMethodId?: number): Promise<UtilityMethodNameAvailabilityResponse> {
    const params = new URLSearchParams({ name });
    if (utilityMethodId !== undefined) params.set('utilityMethodId', String(utilityMethodId));
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/utility-methods/name-availability?${params}`);
  }

  /** The Java utility class generated from all utility methods of the project. */
  getUtilityMethodClass(vsumId: number): Promise<UtilityMethodClassResponse> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/utility-methods/java`);
  }

  /** Metamodel types that utility methods of the project can use. */
  getUtilityMethodTypes(vsumId: number): Promise<UtilityMethodTypeResponse[]> {
    return this.authenticatedRequest(`/api/v1/vsums/${vsumId}/utility-methods/types`);
  }

  /**
   * Fetch Low Code reaction metadata (field definitions for the form editor).
   */
  async getLowCodeReactionsMetadata(): Promise<{ data: import('../types/LowCodeReactionMetadataResponse').LowCodeReactionMetadataResponse; message: string }> {
    return this.authenticatedRequest('/api/lowcode-metadata');
  }
}

// Export a singleton instance
export const apiService = new ApiService();

export interface RuleSetResponse {
  id: number;
  vsumId: number;
  name: string;
  color: string;
  description: string | null;
  oclContent: string;
  createdAt: string;
  updatedAt: string;
}

export interface RuleSetPostRequest {
  name: string;
  color?: string;
  description?: string;
  oclContent?: string;
}

export interface RuleSetPutRequest {
  name: string;
  color?: string;
  description?: string;
  oclContent?: string;
}

/** The kinds of change of a scenario step, as in the Reactions trigger language. */
export type ChangeKind =
  | 'CREATED'
  | 'DELETED'
  | 'INSERTED_AS_ROOT'
  | 'REMOVED_AS_ROOT'
  | 'INSERTED_IN'
  | 'REMOVED_FROM'
  | 'REPLACED_AT'
  | 'ATTRIBUTE_INSERTED'
  | 'ATTRIBUTE_REMOVED'
  | 'ATTRIBUTE_REPLACED';

/** One step of a change scenario. */
export interface ScenarioStep {
  /** nsURI of the metamodel's root package. */
  metamodel: string;
  /** `nsURI#Class`, with the nsURI of the package that directly contains the class. */
  eClass: string;
  /** `nsURI#DeclaringClass.feature`; null for the element kinds. */
  feature: string | null;
  kind: ChangeKind;
}

export interface ScenarioRequest {
  name: string;
  steps: ScenarioStep[];
}

export interface ScenarioResponse {
  id: number;
  vsumId: number;
  name: string;
  steps: ScenarioStep[];
  createdAt: string;
  updatedAt: string;
}

export interface UtilityMethodParameter {
  name: string;
  /** Xtend/Java type, e.g. `SimulinkModel` or `List<Block>`. */
  type: string;
}

export interface UtilityMethodRequest {
  name: string;
  description?: string;
  returnType: string;
  parameters: UtilityMethodParameter[];
  /** Java imports, e.g. `tools.vitruv.methodologisttemplate.model.simulink.*` or `java.util.Set`. */
  imports: string[];
  /** The Xtend method body, without the surrounding braces. */
  body: string;
}

export interface UtilityMethodProblem {
  utilityMethodName: string;
  message: string;
  /** 1-based position relative to the method body, `null` if the problem is not in the body. */
  line: number | null;
  column: number | null;
  /** Only errors keep a utility method from being saved. */
  severity: 'ERROR' | 'WARNING';
}

export interface UtilityMethodResponse {
  id: number;
  vsumId: number;
  name: string;
  description: string | null;
  returnType: string;
  parameters: UtilityMethodParameter[];
  imports: string[];
  body: string;
  /** The utility method as it appears in the generated Xtend class. */
  xtendDefinition: string;
  /** The generated Java method, `null` if the utility method has problems. */
  javaMethod: string | null;
  problems: UtilityMethodProblem[];
  createdAt: string;
  updatedAt: string;
}

export interface UtilityMethodPreviewResponse {
  xtendDefinition: string;
  javaMethod: string | null;
  problems: UtilityMethodProblem[];
}

export interface UtilityMethodNameAvailabilityResponse {
  available: boolean;
  message: string | null;
}

export interface UtilityMethodClassResponse {
  qualifiedClassName: string;
  fileName: string;
  source: string;
  problems: UtilityMethodProblem[];
}

export interface UtilityMethodTypeResponse {
  /** Qualified metamodel package, e.g. `simulink`. */
  metamodel: string;
  name: string;
  /** OCL name, e.g. `simulink::SubSystem`. */
  qualifiedName: string;
  kind: 'CLASS' | 'ENUM' | 'DATATYPE';
  javaName: string;
}

// Example API methods using the authenticated service
// Removed unused userApi and projectApi helpers

// Export the class for testing or custom instances
export { ApiService };

export type {
  BuildFailure,
  BuildProblem,
  BuildProblemSource,
  VsumBuildErrorCode,
  VsumBuildErrorResponse,
  VsumBuildResponse,
  VsumBuildStatus,
} from '../types/vsumBuild';


export type VsumRole = 'OWNER' | 'MEMBER' | 'VIEWER';

export interface VsumUserResponse {
  id: number;
  vsumId: number;
  firstName: string;
  lastName: string;
  email: string;
  role: VsumRole;
  roleEn?: string;
  /** True when the invitee has not registered yet */
  pending?: boolean;
  status?: 'ACTIVE' | 'PENDING';
  createdAt: string;
}

export interface VsumUserPostRequest {
  vsumId: number;
  userId: number;
}

export interface VsumUserInviteRequest {
  vsumId: number;
  email: string;
}

export interface UserSearchItem {
  id: number;
  firstName?: string;
  lastName?: string;
  email: string;
}

/** A library meta model another one depends on, see `findMetaModelDependencies`. */
export interface ResolvedMetaModelDependency {
  metaModel: VsumMetaModelRef;
  /** Whether the VSUM given with the request already contains the meta model. */
  inVsum: boolean;
}

/** The transitive dependencies of a library meta model, by library id. */
export interface MetaModelDependencyResponse {
  metaModelId: number;
  /** The dependencies, nearest first; the requested meta model is not listed. */
  metaModels: ResolvedMetaModelDependency[];
  /** Direct dependencies: the Ecore file of `sourceId` references `targetId`. */
  dependencies: { sourceId: number; targetId: number }[];
  /** References no library meta model matches, as written in the Ecore file. */
  unresolvedReferences: { metaModelId: number; reference: string }[];
}

export interface MetaModelRelationRequest {
  sourceId: number;
  targetId: number;
  /** Stored REACTION file id, or `null` when there is no uploaded `.reactions` file. */
  reactionFileId: number | null;
  fineGranularMetaModelRelationSet?: import('../types/FineGranularMetaModelRelation').EditableFineGranularMetaModelRelation[];
}

export interface ViewRequest {
  /** Existing view. Omitted when the view is created by this request. */
  id?: number | null;
  /** Unique within the VSUM. Omitted to keep the current name. */
  name?: string | null;
  description?: string | null;
  /** Source ids of the metamodels this view uses. */
  metaModelIds: number[];
  fileStorageId: number;
}

export interface VsumSyncChangesPutRequest {
  metaModelIds: number[];
  metaModelRelationRequests: MetaModelRelationRequest[] | null; // you said null for now
  /** Full view list. An empty list deletes every view; omitting the field leaves views unchanged. */
  viewRequests?: ViewRequest[];
}
