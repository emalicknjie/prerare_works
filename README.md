# PreRare Clinic · VR

Desktop + Meta Quest 3S (WebXR). `node build.mjs` writes `dist/index.html`. Netlify builds and hosts it.

Claude fixes: in the headset, point at something, hold the right grip, say what to change, let go.
The note becomes a GitHub issue; Claude Code makes a pull request; Netlify builds a preview; you
Preview / Ship / Discard / Undo from the menu's CLAUDE FIXES page.

Netlify environment variables: VR_PASS, GH_TOKEN, GH_REPO, OPENAI_API_KEY (optional: STT_MODEL, GH_BRANCH).
GitHub secret: CLAUDE_CODE_OAUTH_TOKEN (or ANTHROPIC_API_KEY, see the workflow file).
GitHub setting: Actions → General → allow GitHub Actions to create pull requests.
