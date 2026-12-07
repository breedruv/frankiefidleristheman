export function useRouter() {
  return {
    push(url) { window.commissionerTest.navigation.push(url); },
    refresh() {
      window.commissionerTest.refreshes += 1;
      if (window.commissionerTest.nextData) window.commissionerTest.render(window.commissionerTest.nextData);
    }
  };
}

export async function saveTeamLineup(args) {
  window.commissionerTest.saves.push(args);
  return window.commissionerTest.saveResult;
}
export async function saveMatchups(args) {
  (window.commissionerTest.matchupSaves ||= []).push(args);
  return { ok: true };
}
export async function getRosterSheet() { return { teams: [] }; }
export async function lockWindow() { return { ok: true }; }
export async function leaveCommissioner() {}
