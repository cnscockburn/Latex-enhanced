/**
 * Whether a word is spelt right. The dictionaries know everyday English; this adds how academic words are built,
 * so that “subtask” and “definitional” aren't underlined and a real slip stands out.
 */
export interface Book { correct(w: string): boolean; suggest(w: string): string[] }
/** 0: fine. 1: not a word we know. 2: right on the other side of the Atlantic. */
export type Verdict = 0 | 1 | 2;

// Words papers use that everyday dictionaries leave out.
const KNOWN = new Set(`interpretable uninterpretable linearise linearised linearising linearisation linearize linearized linearizing linearization vygotsky discretise discretised discretisation discretize discretized discretization subtask subtasks subset subsets subgroup subgroups subsample subsamples orthogonalise orthogonalised orthogonalising orthogonalisation orthogonalize orthogonalized orthogonalizing orthogonalization et al etal preprint preprints arxiv dataset datasets metadata estimand estimands estimator estimators regressor regressors covariate covariates variate variates collinear collinearity
interquartile heteroscedastic heteroscedasticity heteroskedastic heteroskedasticity homoscedastic homoscedasticity homoskedastic autocorrelation autocorrelated autoregressive bootstrapped bootstrapping bimodal multimodal unimodal univariate bivariate
multivariate multilevel logit probit logistic softmax sigmoid hyperparameter hyperparameters backpropagation embeddings tokenizer tokeniser tokenized tokenised ablation ablations dyad dyads dyadic triadic scaffolded entailment entailments operationalise operationalised operationalising operationalisation
operationalize operationalized operationalizing operationalization reliabilities accuracies literatures equilibria priors posteriors detrend detrended detrending differenced differencing reframe reframes reframed reframing handoff handoffs ideation contrastive dissociable complementarity citable attentional
misattribute misattributed misattribution reconceptualise reconceptualize reconceptualisation reconceptualization conceptualisation conceptualization disattenuated kalman spearman kruskal wallis wilcoxon mahalanobis levenshtein kolmogorov smirnov bonferroni tukey laplacian hessian jacobian lagrangian hamiltonian bayesian markov gaussian poisson bernoulli sobol
eigenvalue eigenvalues eigenvector eigenvectors nonlinear nonlinearity nonlinearities stochasticity ergodic isotropic anisotropic anisotropy convolutional photonic spintronic nanoscale mesoscale spatiotemporal timescale timescales lookup runtime workflow workflows codebase repo github pseudocode
phenotypic genomic transcriptomic proteomic epigenetic perceptron perceptrons spectroscopy spectrometry online offline website email healthcare stakeholder stakeholders affordance affordances bibliometric scientometric positionality intersectionality reflexivity heuristic heuristics vs eg ie ibid cf viz nb`.split(/\s+/));
// Only beginnings that common slips don't share: “intergrated”, “recuring” and “misstake” must still be caught.
const FRONT: [RegExp, number][] = [[/^(meta|sub|multi|non|hyper|micro|macro|nano|neuro|socio|psycho|pseudo|quasi|over|under|un|pre|post|mis(?!s)|anti|counter|geo|bio|photo|electro|thermo|spatio|super|ultra)/, 5], [/^de/, 7]];
const PART = new Set("pre post non meta sub multi mis un re co de anti inter intra quasi pseudo semi micro macro nano hyper bi tri uni mid ex self neo proto socio psycho bio geo eco cyber e m p t n x y z th st nd rd".split(" "));
// Plurals English doesn't have, which are worth pointing out.
const NO_PLURAL = new Set("informations evidences equipments softwares hardwares knowledges advices furnitures feedbacks researches homeworks machineries sceneries".split(" "));
const bare = (w: string) => w.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC");

import { certain } from "./slips";
export class Speller {
  constructor(private mine: Book, private other: Book) {}
  private in(b: Book, w: string): boolean { return b.correct(w) || (bare(w) !== w && b.correct(bare(w))); }
  private built(b: Book, w: string): boolean {
    const l = w.toLowerCase();
    if (KNOWN.has(bare(l)) || this.in(b, w)) return true;
    if (/s$/.test(l) && !NO_PLURAL.has(l)) { const one = l.endsWith("ies") ? `${l.slice(0, -3)}y` : l.slice(0, -1); if (one.length > 5 && !/(ss|us|is)$/.test(one) && (KNOWN.has(one) || (/(ment|tion|ness|ity|ship|ance|ence|cy|ism|ist|or|er|ology)$/.test(one) && b.correct(one)))) return true; }
    if (/(tion|sion)al(ly)?$/.test(l) && b.correct(l.replace(/al(ly)?$/, ""))) return true;
    for (const [re, least] of FRONT) { const m = re.exec(l); if (m && l.length - m[0].length >= least) { const rest = l.slice(m[0].length); if (b.correct(rest) || KNOWN.has(rest)) return true; } }
    return false;
  }
  check(word: string): Verdict {
    const w = word.replace(/’/g, "'").replace(/'s?$/i, "");
    // Initials, codes and names with capitals inside have no spelling to check.
    if (w.length < 2 || /\p{Lu}/u.test(w.slice(1))) return 0;
    if (NO_PLURAL.has(w.toLowerCase())) return 1;
    if (this.built(this.mine, w)) return 0;
    // Swapping -ise and -ize lets each dictionary vouch for the other's words, and still catches the wrong one.
    if (this.built(this.other, w)) return 2;
    const swap = w.replace(/i[sz](?=(e|ed|es|er|ers|ing|ation|ations|ational)$)/, (x) => (x === "is" ? "iz" : "is"));
    return swap !== w && this.built(this.other, swap) ? 0 : 1;
  }
  /** What a misspelt word must be, if there is only one answer. */
  fix(word: string): string | null { return this.check(word) === 1 ? certain(word, this.mine) : null; }
  /** The likeliest words first: swapped letters, then a doubled or missing one, then the rest. */
  suggest(word: string): string[] {
    const w = word.replace(/’/g, "'"), tail = /'s$/i.exec(w)?.[0] ?? "", base = tail ? w.slice(0, -tail.length) : w, l = base.toLowerCase(), up = base[0] !== base[0].toLowerCase();
    const cost = (s: string) => {
      const t = s.toLowerCase();
      if (t === l) return 5;
      if (t.replace(/z/g, "s") === l.replace(/z/g, "s") || t.replace("our", "or") === l || t === l.replace("our", "or")) return 0;
      if (t.length === l.length) { let i = 0; while (t[i] === l[i]) i++; if (t[i] === l[i + 1] && t[i + 1] === l[i] && t.slice(i + 2) === l.slice(i + 2)) return 0; }
      return 1 + Math.abs(t.length - l.length) * 0.4 + (t[0] === l[0] ? 0 : 1.5) + (t.replace(/(.)\1/g, "$1") === l.replace(/(.)\1/g, "$1") ? -0.8 : 0) + ([...t].sort().join("") === [...l].sort().join("") ? -0.6 : 0);
    };
    // A capital in the suggestion that wasn't in the word means a name or initials, which is rarely meant.
    const list = [...new Set(this.mine.suggest(base))].filter((s) => up || s === s.toLowerCase());
    return list.map((s, i) => ({ s, c: cost(s) + i * 0.01 })).sort((a, b) => a.c - b.c).slice(0, 5).map((x) => (x.s + tail).replace(/'/g, "’"));
  }
}

export interface Token { from: number; to: number; word: string }
/** The words in some text worth checking. Those stuck to a formula or a number are left alone. */
export function tokens(text: string, odd: { from: number; to: number }[] = []): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu)) {
    const from = m.index, to = from + m[0].length, a = text[from - 1] ?? " ", b = text[to] ?? " ";
    if (/[\p{N}\ufffc_@\\]/u.test(a + b) || text.slice(to, to + 3) === "://" || text.slice(from - 2, from) === "//") continue;
    if (odd.some((o) => o.from < to && o.to > from) || /\.\p{L}/u.test(text.slice(to, to + 2)) || (a === "." && /\p{L}/u.test(text[from - 2] ?? ""))) continue;
    if ((b === "-" || a === "-") && PART.has(m[0].toLowerCase())) continue;
    // The small words in names: “De Visser”, “van der Waals”.
    if (/^(de|del|della|der|den|di|da|du|van|von|la|le|el|al|ter|ten|bin|ibn|dos)$/i.test(m[0]) && /^[\s-]+(?:(?:der|den|la|le)\s+)?\p{Lu}/u.test(text.slice(to, to + 8))) continue;
    // Whoever comes before “et al.” is a person.
    if (/^\s+et\s+al/.test(text.slice(to, to + 7)) || (/^\p{Lu}/u.test(m[0]) && /^['’]?s?\s+(and|&)\s+\p{Lu}[\p{L}’'-]+\s+\(?\d{4}/u.test(text.slice(to, to + 40)))) continue;
    out.push({ from, to, word: m[0] });
  }
  return out;
}

/** Which way a paper already spells, from its words. Null if it's too close to call. */
export function leaning(words: string[], british: Speller, american: Speller): "british" | "american" | null {
  let us = 0, gb = 0;
  for (const w of words) { if (british.check(w) === 2) us++; else if (american.check(w) === 2) gb++; }
  return Math.max(us, gb) < 3 || Math.max(us, gb) < 2 * Math.min(us, gb) ? null : gb > us ? "british" : "american";
}

/** The language the paper says it is in, or null if it doesn't. "none" is one we have no words for. */
export function tongue(setup: string): "british" | "american" | "none" | null {
  const m = /\\(?:usepackage\s*\[([^\]]*)\]\s*\{(?:babel|polyglossia)\}|setdefaultlanguage\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\})/.exec(setup.replace(/(?<!\\)%.*/g, ""));
  if (!m) return null;
  const said = (m[1] ?? `${m[3]},${m[2] ?? ""}`).toLowerCase(), main = /main\s*=\s*(\w+)/.exec(said)?.[1] ?? said;
  if (/british|ukenglish|australian|newzealand/.test(main)) return "british";
  if (/american|usenglish|canadian/.test(main)) return "american";
  return /english/.test(main) ? null : /\p{L}/u.test(main) ? "none" : null;
}
