/* On-device French → English translation for supplier documents.
   Runs entirely in the browser (no document text leaves the workspace), so it uses a
   trade and manufacturing glossary rather than a cloud model. Output is labelled as an
   automatic translation; reviewers still decide from the original French. */
(() => {
  "use strict";

  // Longest phrases first. Keys are lowercase, accents kept.
  const phrases = [
    ["certificat d'origine", "certificate of origin"],
    ["certificat de conformité", "certificate of conformity"],
    ["certificat d'usine", "mill certificate"],
    ["certificat matière", "material certificate"],
    ["rapport d'essai", "test report"],
    ["rapport d'inspection", "inspection report"],
    ["fiche technique", "technical data sheet"],
    ["fiche signalétique", "safety data sheet"],
    ["pays d'origine", "country of origin"],
    ["lieu de fabrication", "place of manufacture"],
    ["lieu d'expédition", "place of shipment"],
    ["fabriqué au canada", "made in Canada"],
    ["fabriqué au québec", "made in Quebec"],
    ["produit du canada", "product of Canada"],
    ["bon de commande", "purchase order"],
    ["bon de livraison", "delivery note"],
    ["bordereau d'expédition", "packing slip"],
    ["connaissement", "bill of lading"],
    ["numéro de facture", "invoice number"],
    ["date de facture", "invoice date"],
    ["date de facturation", "invoice date"],
    ["date d'expédition", "ship date"],
    ["date de livraison", "delivery date"],
    ["date d'échéance", "due date"],
    ["date d'émission", "issue date"],
    ["date de fin", "end date"],
    ["date de début", "start date"],
    ["facturé à", "billed to"],
    ["vendu à", "sold to"],
    ["expédié à", "shipped to"],
    ["livré à", "delivered to"],
    ["expédié de", "shipped from"],
    ["conditions de paiement", "payment terms"],
    ["modalités de paiement", "payment terms"],
    ["net 30 jours", "net 30 days"],
    ["prix unitaire", "unit price"],
    ["prix total", "total price"],
    ["montant total", "total amount"],
    ["montant dû", "amount due"],
    ["sous-total", "subtotal"],
    ["frais de transport", "freight charges"],
    ["frais de livraison", "delivery charges"],
    ["numéro de lot", "lot number"],
    ["numéro de coulée", "heat number"],
    ["no de coulée", "heat no."],
    ["n° de coulée", "heat no."],
    ["numéro de pièce", "part number"],
    ["no de pièce", "part no."],
    ["n° de pièce", "part no."],
    ["numéro de série", "serial number"],
    ["numéro d'article", "item number"],
    ["code sh", "HS code"],
    ["code tarifaire", "tariff code"],
    ["classement tarifaire", "tariff classification"],
    ["valeur en douane", "customs value"],
    ["règles d'origine", "rules of origin"],
    ["traitement thermique", "heat treatment"],
    ["composition chimique", "chemical composition"],
    ["propriétés mécaniques", "mechanical properties"],
    ["limite d'élasticité", "yield strength"],
    ["résistance à la traction", "tensile strength"],
    ["limite de rupture", "ultimate strength"],
    ["état de livraison", "delivery condition"],
    ["système de management de la qualité", "quality management system"],
    ["système qualité", "quality system"],
    ["audit de renouvellement", "renewal audit"],
    ["audit de surveillance", "surveillance audit"],
    ["lettre de renouvellement", "renewal letter"],
    ["en vigueur", "in effect"],
    ["valide jusqu'au", "valid until"],
    ["valable jusqu'au", "valid until"],
    ["valide du", "valid from"],
    ["est échu", "has expired"],
    ["est expiré", "has expired"],
    ["depuis le", "since"],
    ["a été reporté", "has been postponed"],
    ["a été reportée", "has been postponed"],
    ["a été émis", "was issued"],
    ["a été émise", "was issued"],
    ["nous certifions que", "we certify that"],
    ["nous déclarons que", "we declare that"],
    ["par la présente", "hereby"],
    ["ci-joint", "attached"],
    ["veuillez trouver", "please find"],
    ["n'hésitez pas à", "do not hesitate to"],
    ["salutations distinguées", "kind regards"],
    ["cordialement", "regards"],
    ["aluminium", "aluminium"],
    ["acier inoxydable", "stainless steel"],
    ["acier au carbone", "carbon steel"],
    ["tôle d'aluminium", "aluminium sheet"],
    ["plaque d'aluminium", "aluminium plate"],
    ["n°", "no."],
    ["nº", "no."],
    ["tps", "GST"],
    ["tvq", "QST"],
    ["tvh", "HST"],
  ].sort((a, b) => b[0].length - a[0].length);

  const words = {
    // grammar
    le: "the", la: "the", les: "the", l: "the", un: "a", une: "a", des: "", du: "of the",
    de: "of", d: "of", au: "to the", aux: "to the", à: "to", et: "and", ou: "or", en: "in",
    dans: "in", sur: "on", sous: "under", par: "by", pour: "for", avec: "with", sans: "without",
    entre: "between", chez: "at", vers: "toward", après: "after", avant: "before", selon: "according to",
    est: "is", sont: "are", été: "been", être: "be", a: "has", ont: "have", avons: "have", avez: "have",
    sera: "will be", seront: "will be", était: "was", qui: "which", que: "that", qu: "that",
    ce: "this", cette: "this", ces: "these", cet: "this", notre: "our", nos: "our", votre: "your",
    vos: "your", leur: "their", leurs: "their", son: "its", sa: "its", ses: "its", nous: "we",
    vous: "you", il: "it", elle: "it", ils: "they", elles: "they", ne: "", n: "", pas: "not",
    plus: "more", moins: "less", très: "very", tous: "all", toutes: "all", tout: "all", chaque: "each",
    aucun: "no", aucune: "no", non: "not", oui: "yes", si: "if", depuis: "since", jusqu: "until",
    // business and trade
    facture: "invoice", factures: "invoices", devis: "quote", soumission: "quotation", commande: "order",
    client: "customer", fournisseur: "supplier", fournisseurs: "suppliers", acheteur: "buyer",
    vendeur: "seller", expéditeur: "shipper", destinataire: "consignee", transporteur: "carrier",
    transport: "freight", expédition: "shipment", livraison: "delivery", douane: "customs",
    devise: "currency", montant: "amount", total: "total", quantité: "quantity", qté: "qty",
    unité: "unit", prix: "price", taxe: "tax", taxes: "taxes", remise: "discount", escompte: "discount",
    payable: "payable", paiement: "payment", reçu: "receipt", date: "date", origine: "origin",
    pays: "country", adresse: "address", téléphone: "telephone", courriel: "email", page: "page",
    description: "description", article: "item", articles: "items", référence: "reference",
    réf: "ref.", numéro: "number", no: "no.", "n°": "no.", lot: "lot", lots: "lots", coulée: "heat",
    pièce: "part", pièces: "parts", produit: "product", produits: "products", matière: "material",
    matériau: "material", matériaux: "materials", nuance: "grade", alliage: "alloy", trempe: "temper",
    épaisseur: "thickness", largeur: "width", longueur: "length", diamètre: "diameter", poids: "weight",
    masse: "mass", dimensions: "dimensions", tolérance: "tolerance", norme: "standard", normes: "standards",
    spécification: "specification", spécifications: "specifications", conforme: "compliant",
    conformité: "conformity", certificat: "certificate", certificats: "certificates", certifié: "certified",
    certification: "certification", déclaration: "declaration", attestation: "attestation",
    signature: "signature", signé: "signed", approuvé: "approved", inspecteur: "inspector",
    inspection: "inspection", essai: "test", essais: "tests", résultat: "result", résultats: "results",
    échantillon: "sample", allongement: "elongation", dureté: "hardness", traction: "tensile",
    élasticité: "yield", résistance: "strength", acier: "steel", aluminium: "aluminium", cuivre: "copper",
    zinc: "zinc", tôle: "sheet", plaque: "plate", barre: "bar", tube: "tube", profilé: "profile",
    laminé: "rolled", extrudé: "extruded", moulé: "cast", fonderie: "foundry", usine: "mill",
    fabricant: "manufacturer", fabrication: "manufacturing", fabriqué: "manufactured", usinage: "machining",
    soudure: "welding", soudage: "welding", peinture: "paint", revêtement: "coating", poudre: "powder",
    audit: "audit", renouvellement: "renewal", renouvelé: "renewed", reporté: "postponed",
    reportée: "postponed", prolongé: "extended", échu: "expired", expiré: "expired", expiration: "expiry",
    valide: "valid", valable: "valid", invalide: "invalid", suspendu: "suspended", retiré: "withdrawn",
    qualité: "quality", lettre: "letter", objet: "subject", madame: "Madam", monsieur: "Sir",
    bonjour: "hello", merci: "thank you", veuillez: "please", agréer: "accept", informer: "inform",
    confirmer: "confirm", confirmons: "confirm", informons: "inform", prévu: "scheduled", prévue: "scheduled",
    nouveau: "new", nouvelle: "new", ancien: "previous", ancienne: "previous", actuel: "current",
    actuelle: "current", prochain: "next", prochaine: "next", dernier: "last", dernière: "last",
    // places
    canada: "Canada", québec: "Quebec", "états-unis": "United States", mexique: "Mexico", taïwan: "Taiwan",
    chine: "China", ontario: "Ontario", montréal: "Montreal",
    // months and days
    janvier: "January", février: "February", mars: "March", avril: "April", mai: "May", juin: "June",
    juillet: "July", août: "August", septembre: "September", octobre: "October", novembre: "November",
    décembre: "December", lundi: "Monday", mardi: "Tuesday", mercredi: "Wednesday", jeudi: "Thursday",
    vendredi: "Friday", jour: "day", jours: "days", mois: "month", année: "year", ans: "years",
  };

  const frenchMarkers = new Set([
    "le", "la", "les", "des", "du", "est", "une", "pour", "avec", "notre", "nous", "été", "facture",
    "expédié", "fournisseur", "coulée", "nuance", "devise", "quantité", "pays", "certificat", "lettre",
    "reporté", "échu", "depuis", "dans", "sur", "sont", "qui", "que", "aux", "au", "de", "et",
  ]);
  const englishMarkers = new Set([
    "the", "and", "of", "to", "is", "for", "with", "our", "invoice", "date", "from", "this", "that",
    "are", "was", "has", "supplier", "certificate", "country", "origin", "quantity", "shipped",
  ]);

  const tokens = (text) => String(text || "").toLowerCase().match(/[\p{L}]+(?:-[\p{L}]+)*/gu) || [];

  // True when a passage reads as French: French function words clearly outnumber
  // English ones, or accented French vocabulary dominates a short label.
  function isFrench(text) {
    const list = tokens(text);
    if (list.length < 3) return false;
    let fr = 0, en = 0;
    for (const word of list) {
      if (frenchMarkers.has(word)) fr += 1;
      if (englishMarkers.has(word)) en += 1;
    }
    const accents = (String(text).match(/[éèêàçùûôîœ]/gi) || []).length;
    return fr >= 2 && fr + accents / 3 > en * 1.5;
  }

  const capitalize = (source, target) =>
    source[0] && source[0] === source[0].toUpperCase() && source[0] !== source[0].toLowerCase()
      ? target.charAt(0).toUpperCase() + target.slice(1)
      : target;

  function translateLine(line) {
    let out = line.replace(/[’‘]/g, "'");
    // Keep proper names such as "Métaux du Pin" or "Rivière de la Paix" intact.
    out = out.replace(
      /\p{Lu}[\p{L}-]*(?: (?:du|de|des|la|le|d'|de la) ?\p{Lu}[\p{L}-]*)+/gu,
      (name) => (/ (?:du|de|des|la|le|d'|de la) ?\p{Lu}/u.test(name) ? "\u0000" + name + "\u0001" : name),
    );
    // Phrases first, case-insensitively, keeping the original's leading capital.
    for (const [fr, en] of phrases) {
      const pattern = new RegExp(`(^|[^\\p{L}])(${fr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?=[^\\p{L}]|$)`, "giu");
      out = out.replace(pattern, (_, lead, match) => lead + "\u0000" + capitalize(match, en) + "\u0001");
    }
    // Then single words outside the phrases already translated. Elisions (l', d', qu', n') split off.
    return out
      .split(/(\u0000[^\u0001]*\u0001)/u)
      .map((part) => {
        if (part.startsWith("\u0000")) return part.slice(1, -1);
        return part.replace(/([\p{L}]+(?:-[\p{L}]+)*)(['’])?/gu, (word, base, apostrophe) => {
          const key = base.toLowerCase();
          if (!Object.hasOwn(words, key)) return word;
          const en = words[key];
          if (!en) return apostrophe ? "" : "";
          return capitalize(base, en) + (apostrophe ? " " : "");
        });
      })
      .join("")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/ +([,.;:)])/g, "$1")
      .trim();
  }

  function toEnglish(text) {
    return String(text || "")
      .split("\n")
      .map((line) => (line.trim() ? translateLine(line) : line))
      .join("\n");
  }

  const esc = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // A single line counts as French when it carries French vocabulary (a glossary
  // phrase, French function words or accents) that English words do not outweigh.
  const phraseKeys = phrases.map(([fr]) => fr);
  function lineIsFrench(line) {
    const list = tokens(line);
    if (!list.length) return false;
    const normalized = " " + line.toLowerCase().replace(/[’‘]/g, "'") + " ";
    let fr = phraseKeys.filter((key) => normalized.includes(key)).length * 2, en = 0;
    for (const word of list) {
      if (frenchMarkers.has(word)) fr += 1;
      if (englishMarkers.has(word)) en += 1;
    }
    const accents = (line.match(/[éèêàçùûôîœ]/gi) || []).length;
    return (fr >= 1 || accents >= 1) && fr * 2 + accents >= en * 2 + 1 && translateLine(line) !== line.trim();
  }

  // HTML block for French text, or "" when there is none. A mostly French passage is
  // translated whole; an English document with French lines gets those lines translated.
  function block(text, { preformatted = false } = {}) {
    let english;
    if (isFrench(text)) english = toEnglish(text);
    else {
      const lines = String(text || "").split("\n").filter((line) => line.trim() && lineIsFrench(line));
      if (!lines.length) return "";
      english = lines.map((line) => `${line.trim()}  →  ${translateLine(line)}`).join("\n");
      preformatted = true;
    }
    const body = preformatted ? `<pre class="raw">${esc(english)}</pre>` : `<p>${esc(english)}</p>`;
    return `<div class="auto-translation" lang="en"><b>English translation</b> <span class="auto-translation-note">Automatic, made on this device. Check the original French before relying on it.</span>${body}</div>`;
  }

  window.TracewayTranslate = Object.freeze({ isFrench, toEnglish, block });
})();
