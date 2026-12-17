/** Canonical school progression order used whenever a class has no explicit
 * next-class mapping. Unknown/custom class names follow the known grades in
 * their configured sort order.
 */
export function compareSchoolClasses(a, b) {
  const key = (name, configuredOrder) => {
    const value = String(name || '').trim();
    let match = value.match(/^kg\s*[- ]?\s*(\d+)$/i);
    if (match) return [0, Number(match[1]), value.toLowerCase()];
    match = value.match(/^(?:class|primary)\s*[- ]?\s*(\d+)$/i);
    if (match) return [1, Number(match[1]), value.toLowerCase()];
    if (/^hre(?:\s|$)/i.test(value)) return [2, 0, value.toLowerCase()];
    return [3, Number(configuredOrder ?? 0), value.toLowerCase()];
  };
  const left = key(a.name, a.sort_order ?? a.sortOrder);
  const right = key(b.name, b.sort_order ?? b.sortOrder);
  return left[0] - right[0] || left[1] - right[1] || left[2].localeCompare(right[2]);
}

export function sortSchoolClasses(classes) {
  return [...classes].sort(compareSchoolClasses);
}

export function isGraduationClass(klass) {
  return Boolean(klass?.is_final) || /^hre(?:\s|$)/i.test(String(klass?.name || '').trim());
}
