// Conventional Commits: https://www.conventionalcommits.org
// semantic-release reads these to pick the next version (see README → Releasing).
export default {
  extends: ["@commitlint/config-conventional"],
  // Long bodies (lists, links, generated release notes) are fine.
  rules: { "body-max-line-length": [0], "footer-max-line-length": [0] },
};
