import { create } from 'zustand';
import { native } from '../services/native';
import { useEditorStore } from './editorStore';
import type {
  AnalysisJob,
  AnalysisSnapshot,
  ProxyMode,
} from '../types/project';

interface AnalysisState {
  snapshots: Record<string, AnalysisSnapshot>;
  jobs: Record<string, AnalysisJob>;
  proxyMode: ProxyMode;
  setProxyMode: (mode: ProxyMode) => void;
  refresh: (assetId: string) => Promise<void>;
  initialize: () => Promise<() => void>;
}

export const useAnalysisStore = create<AnalysisState>((set, get) => ({
  snapshots: {},
  jobs: {},
  proxyMode: 'AUTO',
  setProxyMode: (proxyMode) => set({ proxyMode }),
  refresh: async (assetId) => {
    const asset = useEditorStore
      .getState()
      .project.assets.find(({ id }) => id === assetId);
    if (!asset || asset.missing) return;
    const snapshot = await native.analysisSnapshot(asset.originalPath);
    set((state) => ({
      snapshots: { ...state.snapshots, [assetId]: snapshot },
    }));
  },
  initialize: async () => {
    const dispose = await native.onAnalysisJob((job) => {
      set((state) => ({ jobs: { ...state.jobs, [job.id]: job } }));
      if (job.state === 'completed') void get().refresh(job.assetId);
    });
    return dispose;
  },
}));
