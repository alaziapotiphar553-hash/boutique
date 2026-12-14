/* =========================================================================
   TECH NDJAMENA — Logique applicative (pur JavaScript)
   ========================================================================= */

// ------------------------- ÉTAT GLOBAL -------------------------
let currentUser = null;      // { email, nom, role, uid }
let currentPage = "dashboard";
let charts = {};             // Références Chart.js pour destruction
const COMPTES_PAR_EMAIL = {
  "alazia@gmail.com": { nom: "Alazia", role: "admin" },
  "moussa@gmail.com": { nom: "Moussa", role: "vendeur" }
};
const VENDEUR_NOM = "moussa";

// ------------------------- HELPERS -------------------------
const $ = (sel) => document.querySelector(sel);

function formatFCFA(n) {
  if (n === undefined || n === null || isNaN(n)) return "0 FCFA";
  return Math.round(n).toLocaleString("fr-FR").replace(/\u202f/g, " ") + " FCFA";
}

function todayISO() {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  return new Date(now.getTime() - offset * 60000).toISOString().slice(0, 10);
}

let rolloverInProgress = false;
let rolloverTimer = null;

async function ensurePreviousDaysArchived() {
  if (!currentUser || currentUser.role !== "admin" || rolloverInProgress) return;

  rolloverInProgress = true;
  try {
    const today = todayISO();
    const snap = await db.collection("vente").get();
    const previousDays = [...new Set(
      snap.docs
        .map(doc => doc.data().date)
        .filter(date => date && date < today)
    )].sort();

    for (const day of previousDays) {
      await closeSelectedDay(day);
    }

    if (previousDays.length) {
      navigate(currentPage);
    }
  } catch (error) {
    if (error.code !== "permission-denied") {
      console.error("Archivage automatique du jour précédent:", error);
    }
  } finally {
    rolloverInProgress = false;
  }
}

function scheduleMidnightRollover() {
  if (rolloverTimer) clearTimeout(rolloverTimer);

  const now = new Date();
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  const delay = Math.max(1000, nextMidnight.getTime() - now.getTime());

  rolloverTimer = setTimeout(async () => {
    await ensurePreviousDaysArchived();
    scheduleMidnightRollover();
  }, delay);
}

function formatMonthLabel(month) {
  if (!month) return "";
  const [year, number] = month.split("-").map(Number);
  return new Date(year, number - 1, 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
}

function toCSV(rows, columns) {
  const escape = value => {
    const text = value === undefined || value === null ? "" : String(value);
    return '"' + text.replace(/"/g, '""') + '"';
  };
  const header = columns.map(column => escape(column.label)).join(";");
  const body = rows.map(row => columns.map(column => escape(column.value(row))).join(";")).join("\n");
  return "\uFEFF" + header + "\n" + body;
}

function downloadCSV(filename, rows, columns) {
  const blob = new Blob([toCSV(rows, columns)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function showToast(msg, type = "success") {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast " + type;
  setTimeout(() => t.classList.add("hidden"), 3200);
}

// ------------------------- PRODUITS PAR DÉFAUT -------------------------
const PRODUITS_PAR_DEFAUT = [
  { nom: "Téléphone Android",        prix_achat: 45000, prix_vente_unite: 60000, prix_vente_bloc: 55000, stock: 20 },
  { nom: "Téléphone simple",         prix_achat: 8000,  prix_vente_unite: 12000, prix_vente_bloc: 10000, stock: 30 },
  { nom: "Chargeur",                 prix_achat: 1500,  prix_vente_unite: 2500,  prix_vente_bloc: 2000,  stock: 50 },
  { nom: "Écouteurs",                prix_achat: 1000,  prix_vente_unite: 2000,  prix_vente_bloc: 1500,  stock: 60 },
  { nom: "Coque",                    prix_achat: 500,   prix_vente_unite: 1500,  prix_vente_bloc: 1000,  stock: 80 },
  { nom: "Power Bank",               prix_achat: 6000,  prix_vente_unite: 10000, prix_vente_bloc: 8500,  stock: 25 },
  { nom: "Clé USB 32Go",             prix_achat: 2500,  prix_vente_unite: 4000,  prix_vente_bloc: 3500,  stock: 40 },
  { nom: "Casque Bluetooth",         prix_achat: 7000,  prix_vente_unite: 12000, prix_vente_bloc: 10000, stock: 15 },
  { nom: "Câble USB",                prix_achat: 500,   prix_vente_unite: 1500,  prix_vente_bloc: 1000,  stock: 100 },
  { nom: "Ventilateur rechargeable", prix_achat: 4000,  prix_vente_unite: 7000,  prix_vente_bloc: 6000,  stock: 18 }
];

// ------------------------- INITIALISATION DES PRODUITS -------------------------
async function seedOnce() {
  if (!firebaseConfigured) return;

  // Produits par défaut
  const snap = await db.collection("products").limit(1).get();
  if (snap.empty) {
    const batch = db.batch();
    PRODUITS_PAR_DEFAUT.forEach(p => batch.set(db.collection("products").doc(), p));
    await batch.commit();
  }
}

// ------------------------- AUTHENTIFICATION -------------------------
if (!firebaseConfigured) {
  $("#login-error").textContent = "⚠️ Configurez Firebase dans firebase-config.js avant d'utiliser l'application.";
  $("#login-form").querySelector("button").disabled = true;
} else {
  auth.onAuthStateChanged(async (user) => {
    if (user) {
    const email = (user.email || "").toLowerCase();
    const profile = COMPTES_PAR_EMAIL[email];
    if (!profile) {
      currentUser = null;
      $("#login-error").textContent = "Ce compte n'est pas autorisé à accéder à l'application.";
      await auth.signOut();
      return;
    }
    currentUser = { uid: user.uid, email, nom: profile.nom, role: profile.role };

    if (currentUser.role === "admin") {
      try {
        await seedOnce();
        await ensurePreviousDaysArchived();
        scheduleMidnightRollover();
      } catch (error) {
        console.error("Initialisation des produits :", error);
      }
    }

    $("#login-page").classList.add("hidden");
    $("#app-page").classList.remove("hidden");
    renderSidebar();
    navigate(currentUser.role === "admin" ? "dashboard" : "nouvelle-vente");
    } else {
      currentUser = null;
      $("#login-page").classList.remove("hidden");
      $("#app-page").classList.add("hidden");
    }
  });
}

// Affichage du mot de passe
$("#toggle-password").addEventListener("click", () => {
  const passwordInput = $("#login-password");
  const toggleButton = $("#toggle-password");
  const showPassword = passwordInput.type === "password";

  passwordInput.type = showPassword ? "text" : "password";
  toggleButton.setAttribute("aria-label", showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe");
  toggleButton.setAttribute("aria-pressed", String(showPassword));
});

// Formulaire de connexion
$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("#login-email").value.trim();
  const pass = $("#login-password").value;
  const errBox = $("#login-error");
  errBox.textContent = "";
  if (!firebaseConfigured) {
    errBox.textContent = "⚠️ Configurez Firebase dans firebase-config.js avant d'utiliser l'application.";
    return;
  }
  try {
    await auth.signInWithEmailAndPassword(email, pass);
  } catch (err) {
    errBox.textContent = "❌ " + (err.code === "auth/invalid-credential"
      ? "Email ou mot de passe incorrect."
      : err.message);
  }
});

$("#logout-btn").addEventListener("click", () => auth.signOut());

// ------------------------- SIDEBAR / NAVIGATION -------------------------
function renderSidebar() {
  $("#user-info").innerHTML = `
    <strong>${currentUser.nom}</strong><br/>
    ${currentUser.email}<br/>
    <em>${currentUser.role === "admin" ? "👑 Administrateur" : "🧑‍💼 Vendeur"}</em>
  `;
  const menus = currentUser.role === "admin"
    ? [
        { key: "dashboard",  label: "📊 Dashboard" },
        { key: "analyses",   label: "📈 Analyses" },
        { key: "benefices",  label: "💵 Bénéfices" },
        { key: "achats",     label: "🛒 Achats / Stock" },
        { key: "predictions",label: "🔮 Prédictions" },
        { key: "vendeurs",   label: "👥 Vendeurs" },
        { key: "historique", label: "🗂️ Historique" }
      ]
    : [
        { key: "nouvelle-vente", label: "🛍️ Nouvelle Vente" },
        { key: "stock",          label: "📦 Stock Restant" },
        { key: "mes-ventes",     label: "🧾 Mes Ventes du Jour" }
      ];
  const nav = $("#nav-menu");
  nav.innerHTML = "";
  menus.forEach(m => {
    const btn = document.createElement("button");
    btn.className = "nav-item";
    btn.dataset.key = m.key;
    btn.textContent = m.label;
    btn.onclick = () => navigate(m.key);
    nav.appendChild(btn);
  });
}

function navigate(pageKey) {
  if (!currentUser) return;

  const pagesAutorisees = currentUser?.role === "admin"
    ? ["dashboard", "analyses", "benefices", "achats", "predictions", "vendeurs", "historique"]
    : ["nouvelle-vente", "stock", "mes-ventes"];
  if (!pagesAutorisees.includes(pageKey)) {
    showToast("Cette page n'est pas accessible avec votre compte.", "error");
    return;
  }

  currentPage = pageKey;
  document.querySelectorAll(".nav-item").forEach(b => {
    b.classList.toggle("active", b.dataset.key === pageKey);
  });
  // Détruit les anciens graphiques
  Object.values(charts).forEach(c => { try { c.destroy(); } catch(_){} });
  charts = {};

  const titles = {
    "dashboard": "📊 Dashboard",
    "analyses": "📈 Analyses",
    "benefices": "💵 Bénéfices par produit",
    "achats": "🛒 Achats / Stock",
    "predictions": "🔮 Prédictions",
    "vendeurs": "👥 Gestion des vendeurs",
    "historique": "🗂️ Historique des ventes",
    "nouvelle-vente": "🛍️ Nouvelle Vente",
    "stock": "📦 Stock Restant",
    "mes-ventes": "🧾 Mes Ventes du Jour"
  };
  $("#page-title").textContent = titles[pageKey] || "";

  const renderers = {
    "dashboard": renderDashboard,
    "analyses": renderAnalyses,
    "benefices": renderBenefices,
    "achats": renderAchats,
    "predictions": renderPredictions,
    "vendeurs": renderVendeurs,
    "historique": renderHistorique,
    "nouvelle-vente": renderNouvelleVente,
    "stock": renderStock,
    "mes-ventes": renderMesVentes
  };
  renderers[pageKey]().catch(e => {
    console.error(e);
    $("#page-content").innerHTML = `<div class="card">❌ Erreur : ${e.message}</div>`;
  });
}

// ------------------------- CHARGEMENT DES DONNÉES -------------------------
async function loadProducts() {
  const snap = await db.collection("products").get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function loadSales() {
  let query = db.collection("vente");
  if (currentUser.role !== "admin") {
    query = query.where("vendeurNom", "==", VENDEUR_NOM);
  }
  const snap = await query.get();
  const live = snap.docs.map(d => ({ id: d.id, ...d.data(), archived: false }));

  if (currentUser.role === "admin") {
    try {
      const historySnap = await db.collection("historique_journaliers").get();
      const archived = historySnap.docs.flatMap(d => {
        const archive = d.data();
        return (archive.ventes || []).map((sale, index) => ({
          id: `${d.id}-${index}`,
          ...sale,
          archived: true
        }));
      });
      return [...live, ...archived];
    } catch (e) {
      if (e.code !== "permission-denied") console.error("Historique non disponible:", e);
    }
  }

  return live;
}

async function loadDailyHistory() {
  try {
    const snap = await db.collection("historique_journaliers").orderBy("date", "desc").get();
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (e) {
    if (e.code === "permission-denied") return [];
    throw e;
  }
}

async function deleteAllSales() {
  if (!currentUser || currentUser.role !== "admin") {
    throw new Error("Seul l'administrateur peut supprimer toutes les ventes.");
  }
  await auth.currentUser.getIdToken(true);

  const collections = ["vente", "historique_journaliers"];
  let deleted = 0;

  for (const collectionName of collections) {
    const snap = await db.collection(collectionName).get();
    for (let index = 0; index < snap.docs.length; index += 450) {
      const batch = db.batch();
      snap.docs.slice(index, index + 450).forEach(doc => batch.delete(doc.ref));
      await batch.commit();
      deleted += snap.docs.slice(index, index + 450).length;
    }
  }

  return deleted;
}

async function confirmAndDeleteAllSales(button) {
  if (!window.confirm("Supprimer définitivement toutes les ventes actives et tout l'historique ? Cette action est irréversible.")) return;

  const validation = window.prompt("Tapez SUPPRIMER pour confirmer la suppression totale.");
  if (validation !== "SUPPRIMER") return;

  if (button) button.disabled = true;
  try {
    const deleted = await deleteAllSales();
    showToast(`${deleted} élément(s) supprimé(s). Toutes les ventes ont été effacées.`, "success");
    navigate(currentPage);
  } catch (e) {
    console.error("Suppression totale des ventes:", e);
    showToast("❌ " + (e.message || "Suppression impossible."), "error");
  } finally {
    if (button) button.disabled = false;
  }
}

async function closeSelectedDay(day) {
  if (!currentUser || currentUser.role !== "admin") {
    throw new Error("Seul l'administrateur peut clôturer une journée.");
  }
  await auth.currentUser.getIdToken(true);

  let snap;
  try {
    snap = await db.collection("vente").where("date", "==", day).get();
  } catch (e) {
    throw new Error("Permission refusée pour lire la collection vente : " + (e.message || "accès refusé"));
  }
  if (snap.empty) throw new Error("Aucune vente à clôturer pour le " + day + ".");

  let existing;
  try {
    existing = await db.collection("historique_journaliers").doc(day).get();
  } catch (e) {
    throw new Error("Permission refusée pour lire historique_journaliers : " + (e.message || "accès refusé"));
  }
  const archiveData = existing.exists ? existing.data() : null;
  const ventesActives = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  const ventesArchivees = archiveData?.ventes || [];
  const ventesMap = new Map();
  ventesArchivees.forEach(sale => ventesMap.set(sale.id || JSON.stringify(sale), sale));
  ventesActives.forEach(sale => ventesMap.set(sale.id, sale));
  const ventes = [...ventesMap.values()];

  const totalCA = ventes.reduce((sum, sale) => sum + Number(sale.total_vente || 0), 0);
  const totalBenefice = ventes.reduce((sum, sale) => sum + Number(sale.benefice || 0), 0);
  const quantite = ventes.reduce((sum, sale) => sum + Number(sale.quantite || 0), 0);
  const vendeurs = {};
  const produits = {};

  ventes.forEach(sale => {
    const seller = sale.vendeur || "Vendeur inconnu";
    vendeurs[seller] = vendeurs[seller] || { ventes: 0, quantite: 0, ca: 0, coutAchat: 0, benefice: 0 };
    vendeurs[seller].ventes += 1;
    vendeurs[seller].quantite += Number(sale.quantite || 0);
    vendeurs[seller].ca += Number(sale.total_vente || 0);
    vendeurs[seller].coutAchat += Number(sale.prix_achat || 0) * Number(sale.quantite || 0);
    vendeurs[seller].benefice += Number(sale.benefice || 0);

    const product = sale.produit || "Produit inconnu";
    produits[product] = produits[product] || { quantite: 0, ca: 0, coutAchat: 0, benefice: 0 };
    produits[product].quantite += Number(sale.quantite || 0);
    produits[product].ca += Number(sale.total_vente || 0);
    produits[product].coutAchat += Number(sale.prix_achat || 0) * Number(sale.quantite || 0);
    produits[product].benefice += Number(sale.benefice || 0);
  });

  try {
      await db.collection("historique_journaliers").doc(day).set({
        date: day,
        totalCA,
        totalBenefice,
        quantite,
        nombreVentes: ventes.length,
        vendeurs,
        produits,
        ventes,
        closedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
  } catch (e) {
      throw new Error("Permission refusée pour écrire historique_journaliers : " + (e.message || "accès refusé"));
  }

  try {
    for (const doc of snap.docs) {
      await doc.ref.delete();
    }
  } catch (e) {
    throw new Error("Permission refusée pour supprimer les ventes dans vente : " + (e.message || "accès refusé"));
  }
  const resultData = {
    date: day, totalCA, totalBenefice, quantite, nombreVentes: ventes.length, ventes
  };
  return { date: day, totalCA: resultData.totalCA, totalBenefice: resultData.totalBenefice, quantite: resultData.quantite, nombreVentes: resultData.nombreVentes, ventes: resultData.ventes };
}

function exportSalesPDF(date, ventes, printWindow) {
  const escapeHTML = value => String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
  const ca = ventes.reduce((sum, sale) => sum + Number(sale.total_vente || 0), 0);
  const benefice = ventes.reduce((sum, sale) => sum + Number(sale.benefice || 0), 0);
  const coutAchat = ventes.reduce((sum, sale) => sum + Number(sale.prix_achat || 0) * Number(sale.quantite || 0), 0);
  const quantite = ventes.reduce((sum, sale) => sum + Number(sale.quantite || 0), 0);
  const rows = ventes.map(sale => `
    <tr>
      <td>${escapeHTML(sale.heure || "")}</td>
      <td>${escapeHTML(sale.produit || "")}</td>
      <td>${escapeHTML(sale.quantite || 0)}</td>
      <td>${escapeHTML(sale.type_vente || "")}</td>
      <td>${escapeHTML(sale.vendeur || "")}</td>
      <td>${escapeHTML(formatFCFA(sale.prix_achat))}</td>
      <td>${escapeHTML(formatFCFA(Number(sale.prix_achat || 0) * Number(sale.quantite || 0)))}</td>
      <td>${escapeHTML(formatFCFA(sale.total_vente))}</td>
      <td>${escapeHTML(formatFCFA(sale.benefice))}</td>
    </tr>
  `).join("");

  if (!printWindow) {
    showToast("Autorisez les fenêtres pour ouvrir le PDF du jour.", "error");
    return;
  }
  printWindow.document.write(`<!doctype html>
    <html lang="fr"><head><meta charset="utf-8"><title>Ventes du ${escapeHTML(date)}</title>
    <style>
      body { font-family: Arial, sans-serif; color: #111827; margin: 32px; }
      h1 { font-size: 22px; margin-bottom: 4px; }
      .muted { color: #64748b; margin-bottom: 20px; }
      .summary { display: flex; gap: 24px; margin-bottom: 20px; }
      .summary strong { display: block; font-size: 18px; }
      table { width: 100%; border-collapse: collapse; font-size: 12px; }
      th, td { border: 1px solid #cbd5e1; padding: 7px; text-align: left; }
      th { background: #e2e8f0; }
      @media print { button { display: none; } }
    </style></head><body>
      <h1>Rapport des ventes du ${escapeHTML(date)}</h1>
      <div class="muted">TECH NDJAMENA</div>
      <div class="summary">
        <div><span>Chiffre d'affaires</span><strong>${escapeHTML(formatFCFA(ca))}</strong></div>
        <div><span>Bénéfice</span><strong>${escapeHTML(formatFCFA(benefice))}</strong></div>
        <div><span>Coût d'achat</span><strong>${escapeHTML(formatFCFA(coutAchat))}</strong></div>
        <div><span>Quantités</span><strong>${escapeHTML(quantite)}</strong></div>
      </div>
      <table><thead><tr><th>Heure</th><th>Produit</th><th>Qté</th><th>Type</th><th>Vendeur</th><th>Prix achat</th><th>Coût total</th><th>Total</th><th>Bénéfice</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <button onclick="window.print()">Ouvrir / enregistrer en PDF</button>
    </body></html>`);
  printWindow.document.close();
}

function renderSellerSummaryTable(sellerStats) {
  const entries = Object.entries(sellerStats).sort((a, b) => b[1].benefice - a[1].benefice);
  if (!entries.length) return "";
  const rows = entries.map(([seller, data]) => `
    <tr>
      <td>${seller}</td>
      <td>${data.quantite}</td>
      <td>${formatFCFA(data.coutAchat)}</td>
      <td>${formatFCFA(data.ca)}</td>
      <td><strong>${formatFCFA(data.benefice)}</strong></td>
    </tr>
  `).join("");
  return `
    <div class="card">
      <h3>👥 Performance des vendeurs</h3>
      <table>
        <thead><tr><th>Vendeur</th><th>Qté vendue</th><th>Coût d'achat</th><th>Chiffre d'affaires</th><th>Bénéfice</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

async function renderHistorique() {
  if (!currentUser || currentUser.role !== "admin") return;

  const archives = await loadDailyHistory();
  const liveSnap = await db.collection("vente").get();
  const liveVentes = liveSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const currentDay = todayISO();

  const allVentes = [...liveVentes, ...archives.flatMap(archive => (archive.ventes || []).map(sale => ({ ...sale, archived: true })) )];
  const monthKeys = [...new Set(allVentes.map(sale => sale.date ? sale.date.slice(0, 7) : "" ).filter(Boolean))].sort().reverse();

  $("#page-content").innerHTML = `
    <div class="history-toolbar card">
      <div>
        <label for="history-date">Jour</label>
        <input type="date" id="history-date" value="${currentDay}" />
      </div>
      <div>
        <label for="history-month">Mois</label>
        <select id="history-month">
          <option value="">Tous les mois</option>
          ${monthKeys.map(month => `<option value="${month}">${formatMonthLabel(month)}</option>`).join("")}
        </select>
      </div>
      <div class="history-actions">
        <button type="button" id="history-export-live">Exporter en PDF et clôturer</button>
        <button type="button" id="history-delete-all" class="danger-action">🗑️ Supprimer toutes les ventes</button>
      </div>
    </div>
    <div id="history-summary"></div>
    <div id="history-details"></div>
  `;

  function renderHistoryData() {
    const selectedDate = $("#history-date").value;
    const selectedMonth = $("#history-month").value;
    const selectedArchive = archives.find(archive => archive.date === selectedDate);
    const liveDay = liveVentes.filter(sale => sale.date === selectedDate);

    let visible = allVentes.filter(sale => {
      if (selectedMonth && (!sale.date || sale.date.slice(0, 7) !== selectedMonth)) return false;
      if (!selectedMonth && selectedDate && sale.date !== selectedDate) return false;
      return true;
    });

    if (selectedMonth) {
      visible = allVentes.filter(sale => sale.date && sale.date.slice(0, 7) === selectedMonth);
    }

    const ca = visible.reduce((sum, sale) => sum + Number(sale.total_vente || 0), 0);
    const benefice = visible.reduce((sum, sale) => sum + Number(sale.benefice || 0), 0);
    const coutAchat = visible.reduce((sum, sale) => sum + Number(sale.prix_achat || 0) * Number(sale.quantite || 0), 0);
    const quantite = visible.reduce((sum, sale) => sum + Number(sale.quantite || 0), 0);

    const byProduct = {};
    const bySeller = {};
    visible.forEach(sale => {
      const name = sale.produit || "Produit inconnu";
      byProduct[name] = byProduct[name] || { quantite: 0, ca: 0, benefice: 0 };
      byProduct[name].quantite += Number(sale.quantite || 0);
      byProduct[name].ca += Number(sale.total_vente || 0);
      byProduct[name].benefice += Number(sale.benefice || 0);

      const seller = sale.vendeur || "Vendeur inconnu";
      bySeller[seller] = bySeller[seller] || { quantite: 0, ca: 0, coutAchat: 0, benefice: 0 };
      bySeller[seller].quantite += Number(sale.quantite || 0);
      bySeller[seller].ca += Number(sale.total_vente || 0);
      bySeller[seller].coutAchat += Number(sale.prix_achat || 0) * Number(sale.quantite || 0);
      bySeller[seller].benefice += Number(sale.benefice || 0);
    });
    const productRows = Object.entries(byProduct).sort((a, b) => b[1].ca - a[1].ca);
    const top = productRows[0];
    const weak = productRows.length ? [...productRows].sort((a, b) => a[1].ca - b[1].ca)[0] : null;

    $("#history-summary").innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-value">${formatFCFA(ca)}</div><div class="kpi-label">💰 Chiffre d'affaires</div></div>
        <div class="kpi-card"><div class="kpi-value">${formatFCFA(benefice)}</div><div class="kpi-label">💵 Bénéfice</div></div>
        <div class="kpi-card"><div class="kpi-value">${formatFCFA(coutAchat)}</div><div class="kpi-label">🧾 Coût d'achat vendu</div></div>
        <div class="kpi-card"><div class="kpi-value">${quantite}</div><div class="kpi-label">📦 Quantités vendues</div></div>
        <div class="kpi-card"><div class="kpi-value">${visible.length}</div><div class="kpi-label">🧾 Nombre de ventes</div></div>
      </div>
      ${renderSellerSummaryTable(bySeller)}
      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-value">${top ? top[0] : "Aucun"}</div><div class="kpi-label">🏆 Produit fort (${top ? formatFCFA(top[1].ca) : "-"})</div></div>
        <div class="kpi-card"><div class="kpi-value">${weak ? weak[0] : "Aucun"}</div><div class="kpi-label">⚠️ Produit faible (${weak ? formatFCFA(weak[1].ca) : "-"})</div></div>
        <div class="kpi-card"><div class="kpi-value">${selectedArchive ? "Clôturée" : (liveDay.length ? "Active" : "Sans vente")}</div><div class="kpi-label">📅 État du jour</div></div>
      </div>
    `;

    const rows = visible.slice().sort((a, b) => {
      const left = (a.date || "") + (a.heure || "");
      const right = (b.date || "") + (b.heure || "");
      return right.localeCompare(left);
    }).map(sale => `
      <tr>
        <td>${sale.date || ""}</td>
        <td>${sale.heure || ""}</td>
        <td>${sale.produit || ""}</td>
        <td>${sale.quantite || 0}</td>
        <td>${sale.type_vente || ""}</td>
        <td>${sale.vendeur || ""}</td>
        <td>${formatFCFA(sale.prix_achat)}</td>
        <td>${formatFCFA(Number(sale.prix_achat || 0) * Number(sale.quantite || 0))}</td>
        <td>${formatFCFA(sale.total_vente)}</td>
        <td>${formatFCFA(sale.benefice)}</td>
      </tr>
    `).join("");

    $("#history-details").innerHTML = `
      <div class="card">
        <h3>🧾 Ventes détaillées</h3>
        <table>
          <thead><tr><th>Date</th><th>Heure</th><th>Produit</th><th>Qté</th><th>Type</th><th>Vendeur</th><th>Prix achat</th><th>Coût total</th><th>Total</th><th>Bénéfice</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="10">Aucune vente pour cette période.</td></tr>'}</tbody>
        </table>
      </div>
    `;
  }

  $("#history-date").onchange = renderHistoryData;
  $("#history-month").onchange = renderHistoryData;

  $("#history-export-live").onclick = async () => {
    const date = $("#history-date").value;
    if (!date) return showToast("Choisissez une date.", "error");
    if (!window.confirm(`Exporter en PDF puis clôturer la journée du ${date} ? Les ventes seront archivées et retirées des transactions actives.`)) return;

    const button = $("#history-export-live");
    const printWindow = window.open("", "_blank", "width=900,height=700");
    if (!printWindow) {
      showToast("Autorisez les fenêtres pour ouvrir le rapport PDF.", "error");
      return;
    }
    printWindow.document.write("Préparation du rapport PDF...");
    button.disabled = true;
    try {
      const result = await closeSelectedDay(date);
      exportSalesPDF(date, result.ventes, printWindow);
      showToast(`PDF prêt et journée ${date} clôturée : ${formatFCFA(result.totalCA)} de CA.`);
      navigate("historique");
    } catch (e) {
      if (printWindow && !printWindow.closed) printWindow.close();
      let message = e.message || "Clôture impossible.";
      if (e.code === "permission-denied" || /Permission refusée/.test(message)) {
        message = "Permission Firebase refusée. Publiez le bloc historique_journaliers avec isAdmin(), puis autorisez read/delete sur vente.";
      } else if (e.code === "failed-precondition") {
        message = "Clôture refusée : utilisez les règles Firebase compatibles avec les transactions par lot.";
      }
      console.error("Clôture du jour:", e);
      showToast("❌ " + message, "error");
      button.disabled = false;
    }
  };

  $("#history-delete-all").onclick = () => confirmAndDeleteAllSales($("#history-delete-all"));

  renderHistoryData();
}

// ------------------------- PAGE : NOUVELLE VENTE -------------------------
async function renderNouvelleVente() {
  const produits = await loadProducts();
  const options = produits.map(p =>
    `<option value="${p.id}" data-unite="${p.prix_vente_unite}" data-bloc="${p.prix_vente_bloc}" data-stock="${p.stock}">${p.nom} (stock : ${p.stock})</option>`
  ).join("");

  $("#page-content").innerHTML = `
    <div class="card">
      <h3>🛍️ Enregistrer une vente</h3>
      <div class="form-grid">
        <label for="v-search">🔎 Rechercher un produit</label>
        <div class="search-row">
          <input type="search" id="v-search" list="v-products-list" autocomplete="off" placeholder="Tapez la première lettre" />
          <button type="button" id="v-search-btn">Rechercher</button>
        </div>
        <datalist id="v-products-list"></datalist>
        <div id="v-search-status" class="muted"></div>
        <label>📦 Produit</label>
        <select id="v-produit">${options}</select>
        <label>💼 Type de vente</label>
        <select id="v-type">
          <option value="Unité">Unité</option>
          <option value="Bloc">Bloc (remise si ≥ 5)</option>
        </select>
        <label>🔢 Quantité</label>
        <input type="number" id="v-qte" min="1" value="1" />
        <div id="v-total" style="font-size:1.3rem;font-weight:800;color:#1f77b4;"></div>
        <button id="v-submit">✅ Vendre</button>
      </div>
    </div>
  `;

  const selectProduit = $("#v-produit");
  const selectType = $("#v-type");
  const inputQte = $("#v-qte");
  const totalBox = $("#v-total");
  const searchInput = $("#v-search");
  const searchStatus = $("#v-search-status");
  const submitButton = $("#v-submit");
  const allOptions = Array.from(selectProduit.options).map(option => option.cloneNode(true));

  function computeTotal() {
    const opt = selectProduit.selectedOptions[0];
    if (!opt || !opt.dataset.unite || !opt.dataset.bloc) {
      totalBox.textContent = "Aucun produit sélectionné";
      submitButton.disabled = true;
      return;
    }
    const type = selectType.value;
    const qte = parseInt(inputQte.value) || 1;
    const pu = type === "Unité" ? parseFloat(opt.dataset.unite) : parseFloat(opt.dataset.bloc);
    totalBox.textContent = "💰 Total : " + formatFCFA(pu * qte);
    submitButton.disabled = false;
  }

  function searchProducts() {
    const searchTerm = searchInput.value.trim().toLocaleLowerCase("fr");
    const selectedId = selectProduit.value;
    const matches = allOptions.filter(option =>
      option.textContent.toLocaleLowerCase("fr").includes(searchTerm)
    );

    $("#v-products-list").innerHTML = matches.map(option =>
      `<option value="${option.textContent.split(" (stock :")[0].replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}"></option>`
    ).join("");

    selectProduit.innerHTML = "";
    matches.forEach(option => selectProduit.add(option.cloneNode(true)));
    if (matches.length) {
      selectProduit.value = matches.some(option => option.value === selectedId)
        ? selectedId
        : matches[0].value;
      searchStatus.textContent = `${matches.length} produit(s) trouvé(s).`;
    } else {
      const emptyOption = document.createElement("option");
      emptyOption.textContent = "Aucun produit trouvé";
      emptyOption.disabled = true;
      emptyOption.selected = true;
      selectProduit.add(emptyOption);
      searchStatus.textContent = "Modifiez la recherche et réessayez.";
    }
    computeTotal();
  }

  selectProduit.onchange = computeTotal;
  selectType.onchange = computeTotal;
  inputQte.oninput = computeTotal;
  searchInput.oninput = searchProducts;
  $("#v-search-btn").onclick = searchProducts;
  searchInput.onkeydown = event => {
    if (event.key === "Enter") {
      event.preventDefault();
      searchProducts();
    }
  };
  computeTotal();

  $("#v-submit").onclick = async () => {
    const opt = selectProduit.selectedOptions[0];
    if (!opt || !opt.value) return showToast("Sélectionnez un produit.", "error");
    const produitId = opt.value;
    const produitNom = opt.textContent.split(" (")[0];
    const stock = parseInt(opt.dataset.stock);
    const type = selectType.value;
    const qte = parseInt(inputQte.value) || 0;

    if (qte <= 0) return showToast("Quantité invalide", "error");
    if (qte > stock) return showToast("Stock insuffisant !", "error");

    const produitDoc = await db.collection("products").doc(produitId).get();
    const p = produitDoc.data();
    const pu = type === "Unité" ? p.prix_vente_unite : p.prix_vente_bloc;
    const total = pu * qte;
    const benefice = (pu - p.prix_achat) * qte;
    const now = new Date();

    // Enregistrement vente + mise à jour stock (transaction)
    try {
      await db.runTransaction(async (tx) => {
        const pRef = db.collection("products").doc(produitId);
        const sRef = db.collection("vente").doc();
        const pSnap = await tx.get(pRef);
        const currentStock = pSnap.data().stock;
        if (qte > currentStock) throw new Error("Stock insuffisant");
        tx.update(pRef, { stock: currentStock - qte });
        tx.set(sRef, {
          date: todayISO(),
          heure: now.toTimeString().slice(0, 5),
          produit: produitNom,
          quantite: qte,
          type_vente: type,
          vendeur: currentUser.email,
          vendeurNom: VENDEUR_NOM,
          prix_achat: Number(p.prix_achat || 0),
          total_vente: total,
          benefice: benefice,
          createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
      });
      showToast(`✅ Vente enregistrée : ${qte} x ${produitNom} = ${formatFCFA(total)}`);
      searchInput.value = "";
      searchStatus.textContent = "";
      selectProduit.innerHTML = "";
      const emptyOption = document.createElement("option");
      emptyOption.value = "";
      emptyOption.text = "Sélectionnez un produit";
      emptyOption.selected = true;
      selectProduit.add(emptyOption);
      selectType.value = "Unité";
      inputQte.value = "";
      totalBox.textContent = "";
      submitButton.disabled = true;
    } catch (e) {
      showToast("❌ " + e.message, "error");
    }
  };
}

// ------------------------- PAGE : STOCK -------------------------
async function renderStock() {
  const produits = await loadProducts();
  const rows = produits.map(p => {
    const pct = Math.min(p.stock / 100 * 100, 100);
    const low = p.stock < 5;
    return `
      <div class="stock-row">
        <div class="stock-label">
          <strong>${p.nom}</strong>
          <span class="${low ? "alert-red" : "badge-ok"}">
            ${p.stock} unités ${low ? "— ⚠️ BIENTÔT FINI !" : ""}
          </span>
        </div>
        <div class="progress-bar">
          <div class="progress-fill ${low ? "low" : ""}" style="width:${pct}%"></div>
        </div>
      </div>
    `;
  }).join("");
  $("#page-content").innerHTML = `<div class="card"><h3>📦 Stock actuel</h3>${rows}</div>`;
}

// ------------------------- PAGE : MES VENTES DU JOUR -------------------------
async function renderMesVentes() {
  let sales = await loadSales();

  try {
    const historySnap = await db.collection("historique_journaliers").get();
    const archived = historySnap.docs.flatMap(d => {
      const archive = d.data();
      return (archive.ventes || [])
        .filter(s => s.vendeur === currentUser.email)
        .map((s, index) => ({ id: `${d.id}-${index}`, ...s, archived: true }));
    });
    sales = [...sales, ...archived];
  } catch (e) {
    if (e.code !== "permission-denied") console.error("Historique vendeur:", e);
  }

  const allSales = sales.filter((sale, index, list) =>
    list.findIndex(item => item.id === sale.id) === index
  );
  const today = todayISO();

  $("#page-content").innerHTML = `
    <div class="history-toolbar card">
      <div>
        <label for="seller-sales-date">Choisir une date</label>
        <input type="date" id="seller-sales-date" value="${today}" />
      </div>
    </div>
    <div id="seller-sales-summary"></div>
  `;

  function renderSellerSales() {
    const selectedDate = $("#seller-sales-date").value;
    const mine = allSales.filter(s => s.date === selectedDate);
    const total = mine.reduce((a, s) => a + Number(s.total_vente || 0), 0);
    const qte = mine.reduce((a, s) => a + Number(s.quantite || 0), 0);
    const rows = mine.map(s => `
      <tr>
        <td>${s.heure || ""}</td>
        <td>${s.produit || ""}</td>
        <td>${s.quantite || 0}</td>
        <td>${s.type_vente || ""}</td>
        <td>${formatFCFA(s.total_vente)}</td>
      </tr>
    `).join("");

    $("#seller-sales-summary").innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-value">${formatFCFA(total)}</div><div class="kpi-label">💰 Total du ${selectedDate}</div></div>
        <div class="kpi-card"><div class="kpi-value">${qte}</div><div class="kpi-label">📦 Quantité vendue</div></div>
        <div class="kpi-card"><div class="kpi-value">${mine.length}</div><div class="kpi-label">🧾 Nombre de ventes</div></div>
      </div>
      <div class="card">
        <h3>🧾 Détail des ventes du ${selectedDate}</h3>
        ${mine.length ? `
          <table>
            <thead><tr><th>Heure</th><th>Produit</th><th>Qté</th><th>Type</th><th>Total</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        ` : '<p>Aucune vente pour cette date.</p>'}
      </div>
    `;
  }

  $("#seller-sales-date").onchange = renderSellerSales;
  renderSellerSales();
}

// ------------------------- PAGE : DASHBOARD ADMIN -------------------------
async function renderDashboard() {
  await ensurePreviousDaysArchived();
  const sales = (await loadSales()).filter(s => s.date === todayISO());
  const ca = sales.reduce((a, s) => a + Number(s.total_vente || 0), 0);
  const qte = sales.reduce((a, s) => a + Number(s.quantite || 0), 0);
  const ben = sales.reduce((a, s) => a + Number(s.benefice || 0), 0);
  const marge = ca > 0 ? (ben / ca * 100) : 0;

  const stats = {};
  const heures = {};
  sales.forEach(s => {
    const nom = s.produit || "Produit inconnu";
    stats[nom] = stats[nom] || { qte: 0, ca: 0, benefice: 0 };
    stats[nom].qte += Number(s.quantite || 0);
    stats[nom].ca += Number(s.total_vente || 0);
    stats[nom].benefice += Number(s.benefice || 0);
    const heure = (s.heure || "00:00").slice(0, 2);
    heures[heure] = (heures[heure] || 0) + Number(s.quantite || 0);
  });

  const ranked = Object.entries(stats).map(([nom, v]) => ({ nom, ...v }));
  const topQuantite = [...ranked].sort((a, b) => b.qte - a.qte)[0];
  const topChiffre = [...ranked].sort((a, b) => b.ca - a.ca)[0];
  const topBenefice = [...ranked].sort((a, b) => b.benefice - a.benefice)[0];
  const heureTop = Object.entries(heures).sort((a, b) => b[1] - a[1])[0];

  $("#page-content").innerHTML = `
    <div class="admin-danger-actions">
      <button type="button" id="dashboard-delete-all" class="danger-action">🗑️ Supprimer toutes les ventes</button>
    </div>
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-value">${formatFCFA(ca)}</div><div class="kpi-label">💰 Chiffre d'affaires</div></div>
      <div class="kpi-card"><div class="kpi-value">${qte}</div><div class="kpi-label">📦 Quantité vendue</div></div>
      <div class="kpi-card"><div class="kpi-value">${formatFCFA(ben)}</div><div class="kpi-label">💵 Bénéfice total</div></div>
      <div class="kpi-card"><div class="kpi-value">${marge.toFixed(1)} %</div><div class="kpi-label">📈 Marge moyenne</div></div>
    </div>
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-value">${topQuantite ? topQuantite.nom : "Aucun"}</div><div class="kpi-label">🏆 Produit le plus vendu (${topQuantite ? topQuantite.qte + " unités" : "-"})</div></div>
      <div class="kpi-card"><div class="kpi-value">${topChiffre ? topChiffre.nom : "Aucun"}</div><div class="kpi-label">💰 Produit générant le plus d'argent (${topChiffre ? formatFCFA(topChiffre.ca) : "-"})</div></div>
      <div class="kpi-card"><div class="kpi-value">${topBenefice ? topBenefice.nom : "Aucun"}</div><div class="kpi-label">💵 Produit le plus rentable (${topBenefice ? formatFCFA(topBenefice.benefice) : "-"})</div></div>
      <div class="kpi-card"><div class="kpi-value">${heureTop ? heureTop[0] + "h" : "-"}</div><div class="kpi-label">🕐 Heure la plus active (${heureTop ? heureTop[1] + " unités" : "-"})</div></div>
    </div>
    <div class="card">
      <h3>📋 Dernières ventes</h3>
      ${sales.length ? renderSalesTable(sales.slice(-10).reverse()) : "<p>Aucune vente.</p>"}
    </div>
  `;

  $("#dashboard-delete-all").onclick = () => confirmAndDeleteAllSales($("#dashboard-delete-all"));
}

function renderSalesTable(sales) {
  const rows = sales.map(s => `
    <tr>
      <td>${s.date || ""}</td>
      <td>${s.heure || ""}</td>
      <td>${s.produit}</td>
      <td>${s.quantite}</td>
      <td>${s.type_vente}</td>
      <td>${s.vendeur}</td>
      <td>${formatFCFA(s.total_vente)}</td>
      <td>${formatFCFA(s.benefice)}</td>
    </tr>
  `).join("");
  return `
    <table>
      <thead><tr><th>Date</th><th>Heure</th><th>Produit</th><th>Qté</th><th>Type</th><th>Vendeur</th><th>Total</th><th>Bénéfice</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function renderRankTable(entries, label, money = false) {
  if (!entries.length) return "<p>Aucune donnée.</p>";
  const rows = entries.map(([nom, valeur], index) => `
    <tr>
      <td><strong>${index + 1}</strong></td>
      <td>${nom}</td>
      <td>${money ? formatFCFA(valeur) : valeur + " unités"}</td>
    </tr>
  `).join("");
  return `
    <table>
      <thead><tr><th>Rang</th><th>Produit</th><th>${label}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function renderDormantTable(products) {
  if (!products.length) {
    return '<p>Tous les produits ont eu une vente récente ou sont en rupture.</p>';
  }
  const rows = products.map(p => `
    <tr>
      <td>${p.nom}</td>
      <td><strong>${p.stock}</strong></td>
      <td>${p.lastDate || "Jamais vendu"}</td>
      <td>${p.days === null ? "Sans vente enregistrée" : p.days + " jours"}</td>
    </tr>
  `).join("");
  return `
    <table>
      <thead><tr><th>Produit</th><th>Stock restant</th><th>Dernière vente</th><th>Durée sans vente</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

// ------------------------- PAGE : ANALYSES -------------------------
async function renderAnalyses() {
  const sales = await loadSales();
  const produits = await loadProducts();
  if (!sales.length) {
    $("#page-content").innerHTML = `<div class="card"><h3>📊 Analyse des ventes</h3><p>Aucune vente enregistrée pour le moment.</p></div>`;
    return;
  }

  // Agrégations
  const qteParProduit = {};
  const caParProduit = {};
  const benParProduit = {};
  const caParJour = {};
  const caParMois = {};
  const ventesParHeure = {};
  const heatmap = {};   // {jour: {heure: qte}}
  const repartition = { "Unité": 0, "Bloc": 0 };

  sales.forEach(s => {
    const nom = s.produit || "Produit inconnu";
    qteParProduit[nom] = (qteParProduit[nom] || 0) + Number(s.quantite || 0);
    caParProduit[nom] = (caParProduit[nom] || 0) + Number(s.total_vente || 0);
    benParProduit[nom] = (benParProduit[nom] || 0) + Number(s.benefice || 0);
    caParJour[s.date] = (caParJour[s.date] || 0) + Number(s.total_vente || 0);
    if (s.date) caParMois[s.date.slice(0, 7)] = (caParMois[s.date.slice(0, 7)] || 0) + Number(s.total_vente || 0);
    repartition[s.type_vente] = (repartition[s.type_vente] || 0) + Number(s.quantite || 0);

    const jour = new Date(s.date).toLocaleDateString("fr-FR", { weekday: "long" });
    const heure = (s.heure || "00:00").slice(0, 2);
    ventesParHeure[heure] = (ventesParHeure[heure] || 0) + Number(s.quantite || 0);
    heatmap[jour] = heatmap[jour] || {};
    heatmap[jour][heure] = (heatmap[jour][heure] || 0) + Number(s.quantite || 0);
  });

  const topQte = Object.entries(qteParProduit).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topCA = Object.entries(caParProduit).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topBenefice = Object.entries(benParProduit).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const heureTop = Object.entries(ventesParHeure).sort((a, b) => b[1] - a[1])[0];

  const latestSaleByProduct = {};
  sales.forEach(s => {
    if (!s.date) return;
    if (!latestSaleByProduct[s.produit] || s.date > latestSaleByProduct[s.produit]) {
      latestSaleByProduct[s.produit] = s.date;
    }
  });
  const today = new Date(todayISO());
  const dormant = produits.map(p => {
    const lastDate = latestSaleByProduct[p.nom];
    let days = null;
    if (lastDate) {
      days = Math.max(0, Math.floor((today - new Date(lastDate)) / 86400000));
    }
    return { nom: p.nom, stock: Number(p.stock || 0), lastDate: lastDate || null, days };
  }).filter(p => p.stock > 0 && (!p.lastDate || p.days >= 30))
    .sort((a, b) => {
      if (a.days === null && b.days !== null) return -1;
      if (a.days !== null && b.days === null) return 1;
      if (a.days === null && b.days === null) return a.nom.localeCompare(b.nom);
      return b.days - a.days;
    });

  $("#page-content").innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-value">${topQte[0] ? topQte[0][0] : "Aucun"}</div><div class="kpi-label">🏆 Produit le plus vendu (${topQte[0] ? topQte[0][1] + " unités" : "-"})</div></div>
      <div class="kpi-card"><div class="kpi-value">${topCA[0] ? topCA[0][0] : "Aucun"}</div><div class="kpi-label">💰 Produit rapportant le plus (${topCA[0] ? formatFCFA(topCA[0][1]) : "-"})</div></div>
      <div class="kpi-card"><div class="kpi-value">${topBenefice[0] ? topBenefice[0][0] : "Aucun"}</div><div class="kpi-label">💵 Produit le plus rentable (${topBenefice[0] ? formatFCFA(topBenefice[0][1]) : "-"})</div></div>
      <div class="kpi-card"><div class="kpi-value">${heureTop ? heureTop[0] + "h" : "-"}</div><div class="kpi-label">🕐 Heure la plus active (${heureTop ? heureTop[1] + " unités" : "-"})</div></div>
    </div>

    <div class="analysis-grid">
      <div class="card"><h3>📦 Top des quantités vendues</h3>${renderRankTable(topQte, "Quantité")}</div>
      <div class="card"><h3>💰 Top du chiffre d'affaires</h3>${renderRankTable(topCA, "Montant", true)}</div>
      <div class="card"><h3>💵 Top des bénéfices</h3>${renderRankTable(topBenefice, "Bénéfice", true)}</div>
    </div>

    <div class="card"><h3>💹 Évolution du CA par jour</h3><div class="chart-box"><canvas id="chart-ca"></canvas></div></div>
    <div class="card"><h3>🗓️ Évolution du CA par mois</h3><div class="chart-box"><canvas id="chart-mois"></canvas></div></div>
    <div class="card"><h3>🕐 Quantités vendues par heure</h3><div class="chart-box"><canvas id="chart-heures"></canvas></div></div>
    <div class="card"><h3>📦 Quantité vendue par produit</h3><div class="chart-box"><canvas id="chart-produit"></canvas></div></div>
    <div class="card"><h3>🔥 Jour × Heure des ventes</h3><div class="chart-box"><canvas id="chart-heat"></canvas></div></div>
    <div class="card"><h3>🥧 Répartition Unité vs Bloc</h3><div class="chart-box"><canvas id="chart-rep"></canvas></div></div>
    <div class="card"><h3>🐢 Produits restés longtemps sans forte vente</h3>${renderDormantTable(dormant)}</div>
  `;

  // Chart 1 : barres produits
  const produitsSorted = Object.entries(qteParProduit).sort((a, b) => b[1] - a[1]);
  charts.produit = new Chart($("#chart-produit"), {
    type: "bar",
    data: {
      labels: produitsSorted.map(x => x[0]),
      datasets: [{ label: "Quantité vendue", data: produitsSorted.map(x => x[1]),
        backgroundColor: "#1f77b4", borderRadius: 6 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
  });

  // Chart 2 : ligne CA par jour
  const moisSorted = Object.keys(caParMois).sort();
  charts.mois = new Chart($("#chart-mois"), {
    type: "bar",
    data: {
      labels: moisSorted,
      datasets: [{ label: "CA (FCFA)", data: moisSorted.map(m => caParMois[m]), backgroundColor: "#16a34a", borderRadius: 6 }]
    },
    options: { responsive: true, maintainAspectRatio: false }
  });

  const heuresSorted = Object.keys(ventesParHeure).sort();
  charts.heures = new Chart($("#chart-heures"), {
    type: "bar",
    data: {
      labels: heuresSorted.map(h => h + "h"),
      datasets: [{ label: "Quantité vendue", data: heuresSorted.map(h => ventesParHeure[h]), backgroundColor: "#e67e22", borderRadius: 6 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
  });

  const joursSorted = Object.keys(caParJour).sort();
  charts.ca = new Chart($("#chart-ca"), {
    type: "line",
    data: {
      labels: joursSorted,
      datasets: [{ label: "CA (FCFA)", data: joursSorted.map(d => caParJour[d]),
        borderColor: "#1f77b4", backgroundColor: "rgba(31,119,180,0.15)",
        fill: true, tension: 0.3, pointRadius: 5 }]
    },
    options: { responsive: true, maintainAspectRatio: false }
  });

  // Chart 3 : heatmap simulée avec matrice de bulles (Chart.js ne gère pas la heatmap nativement)
  // On utilise un bubble chart avec taille/couleur selon la quantité.
  const joursOrdre = ["lundi","mardi","mercredi","jeudi","vendredi","samedi","dimanche"];
  const heuresDispos = [...new Set(sales.map(s => (s.heure||"00:00").slice(0,2)))].sort();
  const bubblesData = [];
  joursOrdre.forEach((j, yi) => {
    heuresDispos.forEach((h, xi) => {
      const val = (heatmap[j] && heatmap[j][h]) || 0;
      if (val > 0) bubblesData.push({ x: xi, y: yi, r: Math.min(val * 3, 30), val, jour: j, heure: h });
    });
  });
  const maxVal = Math.max(...bubblesData.map(b => b.val), 1);
  charts.heat = new Chart($("#chart-heat"), {
    type: "bubble",
    data: {
      datasets: [{
        label: "Ventes",
        data: bubblesData,
        backgroundColor: bubblesData.map(b => {
          const alpha = 0.25 + (b.val / maxVal) * 0.75;
          return `rgba(230, 126, 34, ${alpha})`;
        })
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { min: -0.5, max: heuresDispos.length - 0.5,
             ticks: { callback: v => heuresDispos[v] ? heuresDispos[v] + "h" : "" }, title: { display: true, text: "Heure" } },
        y: { min: -0.5, max: joursOrdre.length - 0.5,
             ticks: { callback: v => joursOrdre[v] ? joursOrdre[v] : "" }, title: { display: true, text: "Jour" } }
      },
      plugins: {
        tooltip: { callbacks: { label: ctx => {
          const b = ctx.raw;
          return `${b.jour} à ${b.heure}h : ${b.val} vendu(s)`;
        }}}
      }
    }
  });

  // Chart 4 : camembert
  charts.rep = new Chart($("#chart-rep"), {
    type: "doughnut",
    data: {
      labels: Object.keys(repartition),
      datasets: [{ data: Object.values(repartition),
        backgroundColor: ["#3498db", "#e67e22"] }]
    },
    options: { responsive: true, maintainAspectRatio: false }
  });
}

// ------------------------- PAGE : BÉNÉFICES -------------------------
async function renderBenefices() {
  const sales = await loadSales();
  if (!sales.length) {
    $("#page-content").innerHTML = `<div class="card">Aucune donnée.</div>`;
    return;
  }
  const map = {};
  sales.forEach(s => {
    if (!map[s.produit]) map[s.produit] = { benefice: 0, qte: 0, ca: 0 };
    map[s.produit].benefice += Number(s.benefice || 0);
    map[s.produit].qte += Number(s.quantite || 0);
    map[s.produit].ca += Number(s.total_vente || 0);
  });
  const list = Object.entries(map).map(([nom, v]) => ({ nom, ...v }))
    .sort((a, b) => b.benefice - a.benefice);

  const rows = list.map(x => `
    <tr>
      <td>${x.nom}</td>
      <td>${x.qte}</td>
      <td>${formatFCFA(x.ca)}</td>
      <td><strong>${formatFCFA(x.benefice)}</strong></td>
      <td>${x.ca > 0 ? (x.benefice / x.ca * 100).toFixed(1) : 0} %</td>
    </tr>
  `).join("");

  $("#page-content").innerHTML = `
    <div class="card">
      <h3>💵 Classement des produits par bénéfice</h3>
      <table>
        <thead><tr><th>Produit</th><th>Qté vendue</th><th>CA</th><th>Bénéfice</th><th>Marge %</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="card"><h3>📊 Bénéfice par produit</h3><div class="chart-box"><canvas id="chart-ben"></canvas></div></div>
  `;

  charts.ben = new Chart($("#chart-ben"), {
    type: "bar",
    data: {
      labels: list.map(x => x.nom),
      datasets: [{ label: "Bénéfice (FCFA)", data: list.map(x => x.benefice),
        backgroundColor: "#16a34a", borderRadius: 6 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
  });
}

// ------------------------- PAGE : ACHATS / STOCK -------------------------
async function renderAchats() {
  const produits = await loadProducts();
  $("#page-content").innerHTML = `
    <div class="card">
      <h3>➕ Nouveau produit</h3>
      <div class="form-grid">
        <label for="np-nom">Nom du produit</label>
        <input type="text" id="np-nom" required />
        <label for="np-prix-achat">Prix d'achat unitaire (FCFA)</label>
        <input type="number" id="np-prix-achat" min="0" step="1" required />
        <label for="np-prix-unite">Prix de vente à l'unité (FCFA)</label>
        <input type="number" id="np-prix-unite" min="1" step="1" required />
        <label for="np-prix-bloc">Prix de vente en bloc (FCFA)</label>
        <input type="number" id="np-prix-bloc" min="1" step="1" required />
        <label for="np-stock">Quantité initiale</label>
        <input type="number" id="np-stock" min="1" step="1" required />
        <button type="button" id="np-submit">Ajouter le produit</button>
      </div>
    </div>
    <div class="card">
      <h3>📦 État du stock</h3>
      <table>
        <thead><tr><th>Produit</th><th>Prix achat</th><th>Prix vente unité</th><th>Prix vente bloc</th><th>Stock</th><th>Actions</th></tr></thead>
        <tbody>
          ${produits.map(p => `
            <tr data-product-id="${p.id}">
              <td><input class="stock-input product-name" type="text" value="${p.nom.replace(/"/g, '&quot;')}" /></td>
              <td><input class="stock-input product-buy" type="number" min="0" step="1" value="${Number(p.prix_achat || 0)}" /></td>
              <td><input class="stock-input product-unit" type="number" min="1" step="1" value="${Number(p.prix_vente_unite || 0)}" /></td>
              <td><input class="stock-input product-block" type="number" min="1" step="1" value="${Number(p.prix_vente_bloc || 0)}" /></td>
              <td><input class="stock-input product-stock" type="number" min="0" step="1" value="${Number(p.stock || 0)}" /></td>
              <td class="product-actions">
                <button type="button" class="stock-save">Enregistrer</button>
                <button type="button" class="stock-delete">Supprimer</button>
              </td>
            </tr>`).join("")}
        </tbody>
      </table>
    </div>
  `;

  $("#np-submit").onclick = async () => {
    const nom = $("#np-nom").value.trim();
    const valeurs = [
      $("#np-prix-achat").value,
      $("#np-prix-unite").value,
      $("#np-prix-bloc").value,
      $("#np-stock").value
    ];

    if (!nom) return showToast("Saisissez le nom du produit.", "error");
    if (valeurs.some(valeur => valeur.trim() === "")) {
      return showToast("Remplissez tous les champs de prix et de quantité.", "error");
    }
    const [prixAchat, prixUnite, prixBloc, stockInitial] = valeurs.map(Number);
    if (![prixAchat, prixUnite, prixBloc, stockInitial].every(Number.isFinite)
      || prixAchat < 0 || prixUnite <= 0 || prixBloc <= 0
      || !Number.isInteger(stockInitial) || stockInitial <= 0) {
      return showToast("Vérifiez les prix et la quantité initiale.", "error");
    }

    const button = $("#np-submit");
    button.disabled = true;
    try {
      const firebaseUser = auth.currentUser;
      const sessionEmail = (firebaseUser && firebaseUser.email
        ? firebaseUser.email
        : "aucun utilisateur"
      ).toLowerCase();
      if (sessionEmail !== "alazia@gmail.com") {
        throw new Error("Compte admin attendu: alazia@gmail.com. Session actuelle: " + sessionEmail);
      }

      await firebaseUser.getIdToken(true);
      const productRef = db.collection("products").doc();
      await productRef.set({
        nom,
        prix_achat: prixAchat,
        prix_vente_unite: prixUnite,
        prix_vente_bloc: prixBloc,
        stock: stockInitial
      });

      showToast("Produit ajouté au stock.");
      navigate("achats");
    } catch (e) {
      const message = e.code === "permission-denied"
        ? "Permission refusée : l'admin doit être alazia@gmail.com et les règles publiées doivent autoriser la création dans products."
        : e.message;
      console.error("Ajout du produit:", e);
      showToast("❌ " + message, "error");
      if (document.body.contains(button)) button.disabled = false;
    }
  };

  document.querySelectorAll("tr[data-product-id]").forEach(row => {
    const id = row.dataset.productId;

    row.querySelector(".stock-save").onclick = async () => {
      const nom = row.querySelector(".product-name").value.trim();
      const prixAchat = Number(row.querySelector(".product-buy").value);
      const prixUnite = Number(row.querySelector(".product-unit").value);
      const prixBloc = Number(row.querySelector(".product-block").value);
      const stock = Number(row.querySelector(".product-stock").value);

      if (!nom) return showToast("Le nom du produit est obligatoire.", "error");
      if (![prixAchat, prixUnite, prixBloc, stock].every(Number.isFinite)
        || prixAchat < 0 || prixUnite <= 0 || prixBloc <= 0
        || !Number.isInteger(stock) || stock < 0) {
        return showToast("Vérifiez les prix et le stock.", "error");
      }

      try {
        await db.collection("products").doc(id).update({
          nom,
          prix_achat: prixAchat,
          prix_vente_unite: prixUnite,
          prix_vente_bloc: prixBloc,
          stock
        });
        showToast("Produit modifié.");
        navigate("achats");
      } catch (e) {
        showToast("❌ " + e.message, "error");
      }
    };

    row.querySelector(".stock-delete").onclick = async () => {
      if (!window.confirm("Supprimer définitivement ce produit ?")) return;
      try {
        await db.collection("products").doc(id).delete();
        showToast("Produit supprimé.");
        navigate("achats");
      } catch (e) {
        showToast("❌ " + e.message, "error");
      }
    };
  });
}

// ------------------------- PAGE : PRÉDICTIONS -------------------------
async function renderPredictions() {
  const sales = await loadSales();
  if (sales.length < 3) {
    $("#page-content").innerHTML = `<div class="card">Pas assez de données pour prédire (minimum 3 jours).</div>`;
    return;
  }

  // CA par jour
  const caParJour = {};
  sales.forEach(s => {
    caParJour[s.date] = (caParJour[s.date] || 0) + Number(s.total_vente || 0);
  });
  const jours = Object.keys(caParJour).sort();
  const values = jours.map(j => caParJour[j]);

  // Régression linéaire simple : y = a*x + b (x = index du jour)
  const n = values.length;
  const sumX = (n - 1) * n / 2;
  const sumY = values.reduce((a, b) => a + b, 0);
  const sumXY = values.reduce((a, y, i) => a + i * y, 0);
  const sumX2 = (n - 1) * n * (2 * n - 1) / 6;
  const a = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX) || 0;
  const b = (sumY - a * sumX) / n;

  const moyenne7 = values.slice(-7).reduce((a, b) => a + b, 0) / Math.min(7, values.length);
  const tendance = a; // FCFA / jour

  const predSemaine = moyenne7 * 7 + tendance * 7;
  const predMois    = moyenne7 * 30 + tendance * 30;
  const predAnnee   = moyenne7 * 365 + tendance * 365;

  const baseSemaine = values.slice(-7).reduce((a, b) => a + b, 0) || 1;
  const baseMois    = values.slice(-30).reduce((a, b) => a + b, 0) || 1;
  const baseAnnee   = values.reduce((a, b) => a + b, 0) || 1;

  const evoSem = (predSemaine - baseSemaine) / baseSemaine * 100;
  const evoMois = (predMois - baseMois) / baseMois * 100;
  const evoAnnee = (predAnnee - baseAnnee) / baseAnnee * 100;

  const card = (titre, emoji, pred, evo) => `
    <div class="kpi-card">
      <div class="kpi-label">${emoji} ${titre}</div>
      <div class="kpi-value">${formatFCFA(pred)}</div>
      <div class="kpi-label">${evo >= 0 ? "📈" : "📉"} ${evo >= 0 ? "+" : ""}${evo.toFixed(1)} % vs précédent</div>
    </div>
  `;

  $("#page-content").innerHTML = `
    <div class="kpi-grid">
      ${card("Semaine prochaine", "📅", predSemaine, evoSem)}
      ${card("Mois prochain", "🗓️", predMois, evoMois)}
      ${card("Année prochaine", "📆", predAnnee, evoAnnee)}
    </div>
    <div class="card">
      <h3>📉 Tendance actuelle : ${tendance >= 0 ? "haussière 📈" : "baissière 📉"} (${formatFCFA(tendance)} / jour)</h3>
      <div class="chart-box"><canvas id="chart-pred"></canvas></div>
    </div>
  `;

  // Graphique tendance
  const labels = jours;
  const trendLine = jours.map((_, i) => a * i + b);
  charts.pred = new Chart($("#chart-pred"), {
    type: "line",
    data: {
      labels,
      datasets: [
        { label: "CA réel", data: values, borderColor: "#1f77b4", backgroundColor: "rgba(31,119,180,0.1)", fill: true, tension: 0.3 },
        { label: "Tendance", data: trendLine, borderColor: "#e74c3c", borderDash: [6, 4], tension: 0, pointRadius: 0 }
      ]
    },
    options: { responsive: true, maintainAspectRatio: false }
  });
}

// ------------------------- PAGE : VENDEURS -------------------------
async function renderVendeurs() {
  const vendeurs = Object.entries(COMPTES_PAR_EMAIL)
    .filter(([, profile]) => profile.role === "vendeur")
    .map(([email, profile]) => ({ email, nom: profile.nom }));
  const sales = await loadSales();

  const rows = vendeurs.map(v => {
    const dv = sales.filter(s => s.vendeur === v.email);
    const ca = dv.reduce((a, s) => a + Number(s.total_vente || 0), 0);
    const qte = dv.reduce((a, s) => a + Number(s.quantite || 0), 0);
    return `
      <tr>
        <td>${v.nom || ""}</td>
        <td>${v.email}</td>
        <td>${dv.length}</td>
        <td>${qte}</td>
        <td><strong>${formatFCFA(ca)}</strong></td>
      </tr>
    `;
  }).join("");

  $("#page-content").innerHTML = `
    <div class="card">
      <h3>👥 Performance des vendeurs</h3>
      <table>
        <thead><tr><th>Nom</th><th>Email</th><th>Nb ventes</th><th>Qté vendue</th><th>CA</th></tr></thead>
        <tbody>${rows || "<tr><td colspan='5'>Aucun vendeur.</td></tr>"}</tbody>
      </table>
    </div>
  `;
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", async () => {
    if (!document.hidden) {
      await ensurePreviousDaysArchived();
      scheduleMidnightRollover();
    }
  });

  window.addEventListener("focus", async () => {
    await ensurePreviousDaysArchived();
    scheduleMidnightRollover();
  });
}
