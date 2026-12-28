# ExpenseGuard India

Explainable AI that screens Indian companies' financial statements, finds the unusual ones, explains why, and tells the auditor what to check first.

Every item has an **anomaly score** from 0 to 100. For a company it is the share of 2,724 past statements that were less unusual. For a payment it is the share of the other payments in the same file, and needs at least 50 payments. It measures how unusual something is, not the chance of fraud.

A flag means **unusual, please review**. It is not proof of fraud.

**Credits:** Jeevitha C U started the original repository and did the data cleaning and exploratory analysis (`src/preprocessing/` and `reports/`).

## Open the product

Run `python app.py` and open `http://localhost:8000`. Create an account, then sign in. It needs Python 3.9 or later and no packages.

You can also open `frontend/index.html` directly in a browser. That way there are no accounts and no Gemini.

Upload one CSV or Excel file of up to 500 MB. The website works out what it is and what each column means:

- **Payments** (a ledger, cash book or bank statement): every payment is checked, and the risky ones are listed with the reason and what to check.
- **Company accounts** (one row per company and year, like the project dataset): unusual companies are listed with red flags in rupees and audit steps.

The review is automatic. After the upload you go straight to a finished report, and nothing asks you to decide or fill in anything:

1. **Upload** your file.
2. **Report** has a *Flagged* list with the reasons and what to check first, an *Unflagged* list with the result for each row, and *Graphs*. Print it, or download the flagged report, the unflagged report and your own file without the flagged rows.
3. **Details** shows one item at a time, with a graph of the figures behind each flag and how the item compares with others.

Click any bar, dot or company in a graph to open the items behind it. Uploaded files stay in your browser.

The sun and moon button at the top switches between **light and dark mode** on every page. Until you choose, the website follows your device. Printed reports are always light.

### Expense Assistant, powered by Gemini

**Expense Assistant** opens a chat that gives audit and financial suggestions about the uploaded file: what to check first, why something was flagged, how the business could fix it, or a draft audit note. It does not give investment advice.

It also helps with what was **not** flagged, because not flagged does not mean correct. It can:

- point out unflagged items that still have a warning sign
- pick a sample to check, with the reason for each pick (the same file gives the same sample)
- find unflagged items above an amount
- show these in the list, or download the sample or the rest, with one click

It works in two ways:

- **Built-in guide (default):** answers come from the results and `guide.js`. Nothing is sent anywhere, and no key is needed.
- **Gemini (with a key):** every answer comes live from Google's Gemini server. If Gemini cannot answer, the chat says why and offers to try again. A menu switches between Fast (Gemini 3.5 Flash-Lite), Balanced (the same model, thinking longer) and Smart (Gemini 3 Flash). If the chosen one does not respond, another answers and the chat says so.

When Gemini is on, your questions and part of the results, flagged and not flagged, are sent to Google. Vendor names are replaced with codes, but company names, amounts and descriptions are sent. **On Google's free plan, Google may use this content to improve its products, so use a paid plan for confidential files.** The AI cannot add or remove a flag, and it can be wrong.

## Accounts

People sign up with an email and password. Without signing in, only the sign-in page opens. The website's code can be downloaded by anyone, as it is in this repository, but it holds no user data. The round icon at the top right has *Profile dashboard* and *Sign out*. The dashboard shows totals for all analysed files, previous files, a graph of how much was flagged, personal details, company details and the password. Company details are optional, and the company name is added to printed reports.

**Previous files** lists up to 100 analysed files. The account keeps only a summary: file name, size, date and the number of items checked and flagged. A copy of each file under 50 MB, for the last 10 files, stays in the browser that analysed it, so that it can be opened again. It stays there after signing out, so remove files on a shared computer.

Passwords are stored only as salted scrypt hashes, and people stay signed in for 7 days. Online, everything is kept in MongoDB Atlas. On your own computer, it is kept in the file `userdata/accounts.db`, which is not uploaded to GitHub. Uploaded files are never stored on the server.

There is no "forgot password" email yet, because that needs an email service.


## Put it online with Vercel and MongoDB Atlas

The keys go only in Vercel's settings, never in this repository.

1. In [Vercel](https://vercel.com/new), import this repository. Keep the settings as they are: `vercel.json` has them all.
2. Create a free [MongoDB Atlas](https://www.mongodb.com/cloud/atlas/register) cluster with a database user. Under **Network Access**, allow `0.0.0.0/0`, because Vercel's addresses change. Use a long password for the database user.
3. In Vercel, open **Settings > Environment Variables** and add the values below.
4. Open **Deployments** and choose **Redeploy**, because new values are used only by new deployments.

GitHub Pages and other hosts for static files also show the website, but without accounts, and the assistant then uses only its built-in guide, because they cannot keep a key secret. Never put the key in a file in this repository or in the `frontend/` folder.

| Setting | Meaning | Default |
|---|---|---|
| `MONGODB_URI` | The connection string from Atlas. Accounts need it online. | none |
| `MONGODB_PASSWORD` | The database user's password. When set, it is put into `MONGODB_URI` for you, whatever password is written there. | none |
| `GEMINI_API_KEY` | Your key from [Google AI Studio](https://aistudio.google.com/api-keys). Without it, the built-in guide answers. | none |
| `GEMINI_MODEL` | The model behind Fast. The others are listed in `app.py`. | `gemini-3.5-flash-lite` |
| `APP_URL` | The website's public address | worked out |
| `DATA_DIR` | Folder for the accounts file on your own computer | `userdata` |
| `AI_DAILY_LIMIT` | Most questions a day for the whole site | 500 |

Online, each person can ask 30 questions in 10 minutes. The limits do not apply on your own computer.

Other hosts that run Python work too: install `requirements.txt`, set the same values and start it with `python app.py --public`.

To try it on your computer, run this and open `http://localhost:8000`:

```bash
GEMINI_API_KEY=your-key python app.py
```

## How it works

`Cleaned data → 4 ratios → PCA (3 components) → One-Class SVM → priority and explanation`

| Part | Files |
|---|---|
| Cleaning and EDA (Member 2, Jeevitha C U) | `src/preprocessing/`, `reports/` |
| Feature engineering and PCA (Member 3) | `PCA.ipynb` |
| Model experiments (Member 4) | `Model_training.ipynb` |
| Final model | `ExpenseGuard_Model.ipynb` |
| Website | `frontend/` |

The final model is trained on 2,724 past statements and reviews 910 from FY2026, of which 19 are selected.

### Why One-Class SVM

`Model_training.ipynb` ranked Local Outlier Factor first with default settings. After the team tuned all four models on earlier years, One-Class SVM came first (average precision 0.938 against 0.916 for Local Outlier Factor), so it is the only model in the product. These figures use artificial anomalies, because the data has no confirmed audit outcomes.

### How companies are checked

1. `data.js` holds the trained model. The notebook creates it. It contains no company data: only the uploaded file is analysed.
2. `engine.js` runs the exported One-Class SVM.
3. `redflags.js` runs 14 accounting tests that explain each company. They do not change which companies the model flags.

### How transactions are checked

1. `sheet.js` reads the file. `statements.js` recognises company accounts; otherwise `ledger.js` finds the date, vendor, amount and other columns from their headings and contents.
2. `ledger.js` runs the audit tests: repeated invoices, possible duplicates, non-business spending, large cash payments, unusual size and poor records.
3. `learner.js` trains a One-Class SVM on the uploaded file (50 payments or more), with the same steps as the notebook: scaling, PCA to three components, and tuning of gamma and nu on made-up anomalies. The company model cannot be reused here, because it learned from yearly ratios.
4. `assistant.js` runs the chat, and `app.py` connects it to Gemini when a key is set.

### Screens

`app.py` is the server, `auth.py` handles accounts, `store.py` the database, and `api/index.py` starts the server on Vercel. In `frontend/`, `profile.js` is the profile dashboard and `app.js` handles the upload and the three steps. `payments.js` and `accounts.js` turn a file into a common list of items. `review.js` shows the report and the details, so both kinds of file work the same way. `graphs.js` draws the graphs and `chart.js` the dot chart.

## Retrain the model

1. Open `ExpenseGuard_Model.ipynb` in Google Colab or Jupyter (`pip install -r requirements-notebooks.txt`).
2. Run all cells and provide `financial_unflagged_fiscal_candidate.csv`. The dataset is not in this repository. `src/preprocessing/prepare_dataset.py` creates it from the original workbook.
3. Put the resulting `data.js` in `frontend/`.

## Limits

- Files of 500 MB (about 5 million payments) were tested on a Mac with 8 GB of memory, took about a minute and used about 3 GB. Phones and older computers may run out of memory sooner.
- Real-world accuracy is unknown, because there are no labelled audit outcomes.
- Missing ratios are treated as normal, so they can hide a problem.
- Banks, insurers and NBFCs report differently, so read their flags with care.
- Some bank amounts in the source file look mis-scaled. Ratios are not affected.
