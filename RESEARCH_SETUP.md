# Free Research Data Pipeline (GitHub Pages → Private GitHub Repo → Your Local PC)

Everything in this pipeline is **100% free** and **opt-in** (users must explicitly check consent and click **Submit for Research** before anything is stored).

## Architecture
1. **Frontend (Free):** Hosted on **GitHub Pages** (`coolness` public repo).
2. **Backend API (Free):** **Cloudflare Workers** (`worker/research-worker.js`, 100,000 free requests/day) holds your secret GitHub token safely on the server.
3. **Database / Storage (Free):** A **PRIVATE** GitHub repository (`coolness-research-data`) storing each consented submission in `submissions/<timestamp>_<id>/` (`meta.json`, `art.txt`, `photo.png`).
4. **Local PC Sync (Free):** Run `./bin/sync-research <your-username>` anytime (or via cron) to `git pull` all consented submissions straight onto your laptop!

---

## Step-by-Step Setup (5 Minutes, \$0)

### 1. Push the public `coolness` app to GitHub
```bash
gh auth login
cd /home/ali_abbas/Projects/coolness
gh repo create coolness --public --source=. --remote=origin --push
```
In GitHub: **Settings → Pages → Build and deployment → Source → GitHub Actions**.

### 2. Create a PRIVATE repository for consented research submissions
```bash
gh repo create coolness-research-data --private --add-readme
```

### 3. Create a Fine-Grained GitHub Token (scoped ONLY to the private repo)
1. Open GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Repository access: **Only select repositories** → select `coolness-research-data`.
3. Permissions → Repository permissions → **Contents: Read and write**.
4. Copy the token.

### 4. Deploy `worker/research-worker.js` to Cloudflare Workers (Free)
1. Sign up free at https://dash.cloudflare.com → **Workers & Pages → Create Worker**.
2. Paste the contents of [`worker/research-worker.js`](./worker/research-worker.js) and click **Deploy**.
3. Go to Worker **Settings → Variables and Secrets** and add:
   - `GITHUB_TOKEN` (Secret): your Fine-Grained PAT from Step 3
   - `GITHUB_OWNER`: your GitHub username
   - `GITHUB_REPO`: `coolness-research-data`
   - `ALLOWED_ORIGIN`: `https://<your-username>.github.io`
4. Copy your Worker URL (e.g. `https://coolness-research.<your-sub>.workers.dev`).

### 5. Connect the Frontend & Sync to Your Local PC
1. Open [`public/config.js`](./public/config.js), set:
   ```js
   export const RESEARCH_ENDPOINT = 'https://coolness-research.<your-sub>.workers.dev';
   ```
2. Commit and push `public/config.js`:
   ```bash
   git add public/config.js && git commit -m "Configure research worker URL" && git push
   ```
3. Pull consented submissions onto your local PC anytime:
   ```bash
   ./bin/sync-research <your-username>
   ```
   (Optional automatic hourly sync on Linux: add `0 * * * * /home/ali_abbas/Projects/coolness/bin/sync-research <your-username>` to `crontab -e`.)
