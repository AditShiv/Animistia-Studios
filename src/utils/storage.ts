import type { StudioProject } from '../types/studio';

const STORAGE_KEY = 'animistia_studios_saved_project_v1';

export function saveProjectToLocalStorage(project: StudioProject): {
  ok: boolean;
  error?: string;
} {
  try {
    const serialized = JSON.stringify(project);
    localStorage.setItem(STORAGE_KEY, serialized);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to save project locally',
    };
  }
}

export function loadProjectFromLocalStorage(): {
  project: StudioProject | null;
  error?: string;
} {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { project: null, error: 'No saved project found in browser storage.' };
    }
    const parsed = JSON.parse(raw) as StudioProject;
    if (!parsed || !Array.isArray(parsed.objects)) {
      return { project: null, error: 'Saved project data is invalid.' };
    }
    return { project: parsed };
  } catch (err) {
    return {
      project: null,
      error: err instanceof Error ? err.message : 'Unable to load saved project',
    };
  }
}

export function hasSavedProject(): boolean {
  try {
    return Boolean(localStorage.getItem(STORAGE_KEY));
  } catch {
    return false;
  }
}

export function exportProjectJson(project: StudioProject): void {
  const payload = {
    studio: 'Animistia Studios',
    exportedAt: new Date().toISOString(),
    project,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const safeName =
    project.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'animistia_scene';
  anchor.href = url;
  anchor.download = `${safeName}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
