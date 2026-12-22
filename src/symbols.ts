/** What the maths palette offers. In `put`, @ is where the cursor goes and {} is a gap to fill. */
export interface Symbol { tex: string; name: string; put: string; pkg?: string }
const plain = (list: string, pkg?: string): Symbol[] => list.split(";").map((x) => { const [tex, ...w] = x.trim().split(" "); return { tex, name: w.join(" "), put: `${tex}${/[a-zA-Z]$/.test(tex) ? " " : ""}@`, pkg }; });
const made = (tex: string, put: string, name: string, pkg?: string): Symbol => ({ tex, put, name, pkg });

export const GROUPS: { name: string; list: Symbol[] }[] = [
  { name: "Structures", list: [
    made("\\frac{a}{b}", "\\frac{@}{}", "fraction"), made("x^{n}", "^{@}", "power superscript"), made("x_{i}", "_{@}", "index subscript"), made("x_{i}^{n}", "_{@}^{}", "index and power"),
    made("\\sqrt{x}", "\\sqrt{@}", "square root"), made("\\sqrt[n]{x}", "\\sqrt[n]{@}", "nth root"), made("\\sum_{i=1}^{n}", "\\sum_{@}^{} ", "sum"), made("\\prod_{i=1}^{n}", "\\prod_{@}^{} ", "product"),
    made("\\int_{a}^{b}", "\\int_{@}^{} ", "integral"), made("\\lim_{x\\to 0}", "\\lim_{@ \\to } ", "limit"), made("\\frac{\\mathrm{d}y}{\\mathrm{d}x}", "\\frac{\\mathrm{d}@}{\\mathrm{d}x}", "derivative"), made("\\frac{\\partial f}{\\partial x}", "\\frac{\\partial @}{\\partial x}", "partial derivative"),
    made("\\left(\\frac{a}{b}\\right)", "\\left( @ \\right)", "tall round brackets"), made("\\left[\\frac{a}{b}\\right]", "\\left[ @ \\right]", "tall square brackets"), made("\\left|x\\right|", "\\left| @ \\right|", "absolute value modulus"), made("\\left\\{\\frac{a}{b}\\right\\}", "\\left\\{ @ \\right\\}", "tall curly brackets"),
    made("\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}", "\\begin{pmatrix} @ &  \\\\  &  \\end{pmatrix}", "matrix", "amsmath"), made("\\begin{cases}a\\\\b\\end{cases}", "\\begin{cases} @ & \\text{if } \\\\  & \\text{otherwise} \\end{cases}", "cases piecewise", "amsmath"),
    made("\\text{if}", "\\text{@}", "words text", "amsmath"), made("\\binom{n}{k}", "\\binom{@}{}", "binomial choose", "amsmath"), made("\\hat{x}", "\\hat{@}", "hat estimate"), made("\\bar{x}", "\\bar{@}", "bar mean"), made("\\vec{x}", "\\vec{@}", "vector arrow"), made("\\mathbf{x}", "\\mathbf{@}", "bold vector"), made("\\tilde{x}", "\\tilde{@}", "tilde"), made("\\dot{x}", "\\dot{@}", "dot time derivative"),
  ] },
  { name: "Greek", list: plain("\\alpha;\\beta;\\gamma;\\delta;\\epsilon;\\varepsilon;\\zeta;\\eta;\\theta;\\vartheta;\\iota;\\kappa;\\lambda;\\mu;\\nu;\\xi;\\pi;\\rho;\\sigma;\\tau;\\upsilon;\\phi;\\varphi;\\chi;\\psi;\\omega;\\Gamma;\\Delta;\\Theta;\\Lambda;\\Xi;\\Pi;\\Sigma;\\Phi;\\Psi;\\Omega") },
  { name: "Operators", list: [...plain("\\times multiply;\\cdot dot multiply;\\pm plus or minus;\\mp minus or plus;\\div divide;\\ast star;\\circ compose degree;\\oplus direct sum;\\otimes tensor;\\partial partial;\\nabla gradient del;\\infty infinity;\\cdots dots;\\ldots dots;\\ell script l;\\prime prime;\\sin;\\cos;\\tan;\\log;\\ln;\\exp;\\max;\\min;\\arg;\\det;\\Pr probability"), ...plain("\\iint double integral", "amsmath"), ...plain("\\oint contour integral")] },
  { name: "Relations", list: [...plain("= equals;\\neq not equal;\\leq less than or equal;\\geq greater than or equal;\\ll much less;\\gg much greater;\\approx approximately;\\sim distributed as similar;\\simeq asymptotically;\\equiv identical;\\propto proportional;\\cong congruent;\\in element of;\\notin not in;\\subset subset;\\subseteq subset or equal;\\cup union;\\cap intersection;\\setminus set difference;\\emptyset empty set;\\mid given such that;\\parallel parallel;\\perp independent perpendicular"), ...plain("\\lesssim less than about;\\gtrsim greater than about", "amssymb")] },
  { name: "Arrows and logic", list: plain("\\to right arrow;\\leftarrow left arrow;\\leftrightarrow both ways;\\Rightarrow implies;\\Leftrightarrow if and only if;\\mapsto maps to;\\uparrow up;\\downarrow down;\\forall for all;\\exists there exists;\\neg not;\\land and;\\lor or;\\therefore therefore", undefined).map((s) => (s.tex === "\\therefore" ? { ...s, pkg: "amssymb" } : s)) },
  { name: "Letters", list: [...["R real numbers", "N natural numbers", "Z integers", "Q rationals", "C complex numbers", "E expectation", "P probability"].map((x) => made(`\\mathbb{${x[0]}}`, `\\mathbb{${x[0]}}@`, `${x.slice(2)} blackboard`, "amssymb")), ...["L", "N", "O", "F", "D", "H"].map((x) => made(`\\mathcal{${x}}`, `\\mathcal{${x}}@`, `script ${x}`)), made("\\mathrm{d}x", "\\,\\mathrm{d}@", "differential")] },
];
const ALL = GROUPS.flatMap((g) => g.list);
/** Symbols for a half-typed command, or for a plain word such as “subset”. */
export function find(word: string): Symbol[] {
  const w = word.toLowerCase(), cmd = (s: Symbol) => /^\\([a-zA-Z]+)/.exec(s.put.trim())?.[1] ?? "", rank = (s: Symbol) => (cmd(s) === word ? 0 : cmd(s).startsWith(word) ? 1 : cmd(s).toLowerCase().startsWith(w) ? 2 : s.name.split(" ").some((x) => x.startsWith(w)) ? 3 : 9);
  return ALL.filter((s) => rank(s) < 9).sort((a, b) => rank(a) - rank(b)).slice(0, 12);
}
