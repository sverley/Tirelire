/**
 * Le navigateur refuse-t-il à cette page l'accès à la machine même (#614) ? Seuls certains navigateurs ont
 * cette permission, et ils ne la nomment pas tous de la même façon : là où elle ne se lit pas, rien n'est affirmé (C2).
 */
const NOMS = ['loopback-network', 'local-network-access'];

export async function accesMachineRefuse(): Promise<boolean> {
  const etats = await Promise.all(
    NOMS.map(async (name) => {
      try {
        return (await navigator.permissions.query({ name: name as PermissionName })).state;
      } catch {
        return undefined;
      }
    }),
  );
  return etats.includes('denied');
}
