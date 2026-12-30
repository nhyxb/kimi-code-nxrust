import { getStandaloneMainViewRoute } from '../client/sessionRoute';
import { sessionShellStore } from '../stores/sessionShell';

export function useSubagentsNavigation() {
  function openSubagents(): void {
    getStandaloneMainViewRoute()?.open('subagents');
  }

  function closeSubagents(): void {
    if (sessionShellStore().mainView !== 'subagents') return;
    getStandaloneMainViewRoute()?.close();
  }

  return { openSubagents, closeSubagents };
}
