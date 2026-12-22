import type { Tab } from '@/src/session';

export type TabHistory = { tab: Tab; visited: ReadonlySet<Tab>; history: readonly Tab[] };

/**
 * Selects a tab and retains its scene for the session.
 * @param state Current selection and navigation history.
 * @param next Tab to show.
 * @param remember Whether the current tab becomes a back destination.
 * @returns The next selection and history.
 */
export function visitTab(state: TabHistory, next: Tab, remember = true): TabHistory {
   if (next === state.tab) return state;
   const history = state.history.filter((tab) => tab !== next && tab !== state.tab);
   if (remember) history.push(state.tab);
   return {
      tab: next,
      visited: state.visited.has(next) ? state.visited : new Set([...state.visited, next]),
      history,
   };
}

/**
 * Returns to the previous accessible tab or the app's starting tab.
 * @param state Current selection and navigation history.
 * @param available Tabs allowed by the current connection.
 * @param home The app's starting tab for this connection.
 * @returns The previous selection, or the same state at the end of history.
 */
export function backTab(state: TabHistory, available: readonly Tab[], home: Tab): TabHistory {
   const history = state.history.filter((tab) => available.includes(tab) && tab !== state.tab);
   const previous = history.pop();
   if (previous) return { ...state, tab: previous, history };
   if (state.tab === home) return state;
   return visitTab({ ...state, history: [] }, home, false);
}
