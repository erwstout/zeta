// Conventional Commits: https://www.conventionalcommits.org
// semantic-release reads these to pick the next version (see README → Releasing).
export default {
  extends: ["@commitlint/config-conventional"],
  // Long lines are fine: lists, links, release notes, and Dependabot titles
  // like "chore(deps-dev): bump @scope/long-name from 1.2.3 to 1.3.0 in /apps/web".
  rules: {
    "header-max-length": [0],
    "body-max-line-length": [0],
    "footer-max-line-length": [0],
  },
};
