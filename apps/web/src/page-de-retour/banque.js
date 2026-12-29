// Ce que la page de retour lit de son adresse, et ce qu'elle en offre. Elle n'envoie et ne garde rien ; ce qui vient de
// l'adresse ne s'écrit que comme du texte.
(function () {
  const $ = (id) => document.getElementById(id);
  const adresse = window.location.href;
  const p = new URLSearchParams(window.location.search);
  const erreur = p.get('error');
  const code = p.get('code');
  if (erreur === null && !code && !p.has('state')) {
    $('dit').textContent = 'Cette page sert à l’application Android de Tirelire : quand vous donnez accès à vos comptes pour y lire la banque, votre banque vous ramène ici, et un bouton vous rend à l’application. Il n’y a rien à y faire maintenant.';
    return;
  }
  if (erreur === 'access_denied') {
    $('titre').textContent = 'L’accord n’a pas été donné';
    $('dit').textContent = 'Il a été refusé ou abandonné sur la page de la banque.';
    $('quoi-faire').textContent = 'Revenez dans Tirelire pour recommencer, ou pour vous en passer.';
  } else if (erreur !== null || !code) {
    $('titre').textContent = 'L’accord n’a pas abouti';
    $('dit').textContent = 'La banque ou Enable Banking ne l’a pas donné.';
    const motif = [erreur, p.get('error_description')].filter(Boolean).join(' : ');
    $('motif').textContent = motif ? 'Motif rendu : ' + motif.slice(0, 500) : 'Aucun motif n’est rendu.';
    $('motif').hidden = false;
    $('quoi-faire').textContent = 'Revenez dans Tirelire pour refaire la demande.';
  } else {
    $('titre').textContent = 'La banque a donné son accord';
    $('dit').textContent = 'Il reste à le finir dans Tirelire : rien n’est encore lu.';
    $('quoi-faire').textContent = 'Revenez dans Tirelire, sur le téléphone où vous avez fait la demande.';
  }
  // Le paquet nommé : Android n'ouvre que l'application Tirelire. Absente, le navigateur reste sur cette page.
  $('revenir').href =
    'intent://banque?adresse=' + encodeURIComponent(adresse) + '#Intent;scheme=tirelire;package=fr.tirelire.app;S.browser_fallback_url=' + encodeURIComponent(adresse) + ';end';
  $('copier').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(adresse);
      $('copie').textContent = 'Adresse copiée.';
    } catch {
      $('copie').textContent = 'Rien n’a été copié : l’adresse est sélectionnée ci-dessous, copiez-la à la main.';
      $('adresse').value = adresse;
      $('adresse').hidden = false;
      $('adresse').select();
    }
  });
  $('suite').hidden = false;
})();
