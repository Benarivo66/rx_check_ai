Copyright (c) 2026 Anthony Izekor. All rights reserved.

# rx_check_ai
- https://gemini.google.com/app/7957239ae44b5b91?utm_source=app_launcher&utm_medium=owned&utm_campaign=base_all

# challenges/lessons
1. How to handle multiple names that refer to the same disease
2. Clean data and remove interference with the vector
3. How to differentiate disease from other headings
4. Which ai apikey to use and why
5. Returning the right response
6. model currently experiencing high demands
7. Expanded Query is coming from Gemini's built in knowledge, not from my pdf
8. Don't push any big file to git
9. the frontend was working inside ssh but not outside because I did not set custom tcp for the frontend port (and the backend)

# Tests
1. Test with disease with exact heading with both non-drug and drug treatment e.g Cardiac Arrhythmias
2. Test with disease with exact heading with only drug treatment e.g Thyrotoxicosis
3. Test with disease with alternative names e.g Hypertension/high blood pressure, Hyperlipidaemia/high cholesterol, Cardiac Arrhythmias/irregular heartbeat or dysrhythmias, Pulmonary Oedema/fluid in the lungs or lungs congestion, syncope (fainting)/passing out or blacking out etc
4. Testing with a disease that does not exist in the document

# Disease List Covered
Acute Coronary Syndrome, Cardiac Arrhythmias, Cardiomyopathies, Chronic Stable Angina (Angina Pectoris), Congenital Heart Disease, Coronary Artery Disease, Deep Venous Thrombosis, Heart Failure, Hyperlipidaemia, Hypertension, Infective Endocarditis, Myocarditis, Pericarditis, Peripheral Vascular Disease, Pulmonary Oedema, Rheumatic Fever, Rheumatic Heart Disease, Dizziness, Headaches, Migraine, Meningitis, Parkinsonism, Seizures/Epilepsies, Stroke, Syncope (Fainting), The Paralysed Patient, The Unconscious Patient, Acute Necrotizing Ulcerative Gingivitis, Acute Peri-apical Abscess, Alveolar Osteitis (Dry Socket), Ankylosis, Cellulitis, Dental Caries, Developmental Defects, Gingival Abscess, Juvenile Periodontitis, Neoplasms of the salivary gland, Oral Thrush (Candidiasis), Osteoarthritis, Pericoronitis, Periodontitis, Plaque-Induced Gingivitis, Pulpitis, Recurrent Aphthous Stomatitis (RAS), Rheumatoid Arthritis, Salivary Gland Diseases, Sublingual Sialadenitis, Temporomandibular Joint Disorders, Trauma, Xerostomia (Dry Mouth), Acute Otitis Media, Adenoid Diseases, Chronic Otitis Media, Epistaxis, Foreign Bodies in the Airways, Foreign Bodies in the Ear, Foreign Bodies in the Nose and Rhinoliths, Foreign Body Impaction, Mastoiditis, Nasal Allergy, Otitis Externa, Peritonsillar Abscess (Quinsy), Pharyngitis (Sore Throat), Sinusitis, Tonsillitis, Vertigo, Wax in the Ear, Cushings Syndrome, Diabetes Mellitus, Diabetic Foot Problems, Diabetes in Pregnancy, Obesity, Hypothyroidism (Myxoedema), Thyrotoxicosis.

# Deal with using .pem key from C drive in WSL and connect to EC2
1.Create a Local SSH Folder in WSL:1 min.Open your WSL terminal and 
`run mkdir -p ~/.ssh && chmod 700 ~/.ssh`
Verification: Running `ls -ld ~/.ssh` shows drwx------ owned by your WSL user.
2.Copy the .pem Key from /mnt/c to ~/.ssh:1 min.Copy the file from its Windows path (for example C:\Users\<YourName>\Downloads\my-key.pem becomes /mnt/c/Users/<YourName>/Downloads/my-key.pem):
`cp /mnt/c/Users/<YourName>/Downloads/<your-key>.pem ~/.ssh/<your-key>.pem`
Verification: Running `ls -l ~/.ssh/<your-key>.pem` confirms the file exists inside ~/.ssh/.
3.Lock Down Key Permissions:1 min.
Run `chmod 400 ~/.ssh/<your-key>.pem`
Verification: Running `ls -l ~/.ssh/<your-key>.pem` shows -r-------- (400 permissions).
4.Connect to Your EC2 Instance:1 min.Run `ssh -i ~/.ssh/<your-key>.pem ubuntu@<EC2_PUBLIC_IP>` (type yes if prompted on first connect).Verification: Your terminal prompt changes to ubuntu@ip-...:~$.

# PULL CHANGES
-mkdir -p ~/.ssh
cp /mnt/c/Users/antho/Downloads/rx-check-ai-key.pem ~/.ssh/rx-check-ai-key.pem
chmod 400 ~/.ssh/rx-check-ai-key.pem
<!-- the above because of wsl -->
ls -la ~/.ssh
-ssh -i rx-check-ai-key.pem ubuntu@54.211.106.90
-cd /path/to/your-project
-git pull origin Bud
-cd backend   
-npm install
-cd frontend  
-npm install
-npm run build
-pm2 restart all
-pm2 status
-pm2 logs --lines 50
-Open your app in the browser via your Elastic IP and do a hard refresh (Ctrl + Shift + R or Cmd + Shift + R) so the browser doesn't serve old cached CSS/JS.

# EC2 DEPLOY STEPS
This guide covers deploying, verifying, and updating `rx-check-ai` on an Ubuntu AWS EC2 instance (`t3.micro`) from a local WSL terminal using `npm`, `pm2`, and an Elastic IP (`54.211.106.90`).

---

## 1. AWS Console Setup

1. **Launch EC2 Instance**
   * Launch an Ubuntu instance (`t3.micro`, e.g. in `us-east-1a`) and name it `rx-check-ai`.
2. **Allocate & Associate an Elastic IP**
   * Go to **EC2 → Elastic IPs → Allocate Elastic IP address**.
   * Select the newly allocated IP (`54.211.106.90`), click **Actions → Associate Elastic IP address**, and attach it to your `rx-check-ai` instance so the public IP does not change on reboot or stop/start.
3. **Configure Security Group Inbound Rules**
   * Open inbound TCP traffic on your instance's security group for:
     * Port `22` (SSH)
     * Port `4000` (Backend API)
     * Port `5173` (Frontend)

---

## 2. Initial Server Setup (From WSL)

1. **SSH into EC2 and clone the repository**
   ```bash
   ssh -i /path/to/your-key.pem ubuntu@54.211.106.90
   git clone <your-repo-url> ~/rx_check_ai
   ```

2. **Install dependencies and configure the backend**
   ```bash
   cd ~/rx_check_ai
   npm install
   ```
   * Configure backend environment variables (API keys, backend port `4000`, and CORS origin allowing `http://54.211.106.90:5173`) as required by your backend setup.

3. **Configure `VITE_API_URL` and build the frontend**
   * Vite bakes `VITE_*` variables into the built bundle at build time, so `frontend/.env` must be set before `npm run build`:
   ```bash
   cd ~/rx_check_ai/frontend
   echo "VITE_API_URL=[http://54.211.106.90:4000](http://54.211.106.90:4000)" > .env
   npm install
   npm run build
   grep -rn "54.211.106.90" dist/ | head -n 3
   ```

4. **Start processes with PM2 and enable auto-start on boot**
   ```bash
   # Start your backend and frontend processes under pm2, then persist:
   pm2 status
   pm2 save
   pm2 startup
   ```
   * If `pm2 startup` outputs a `sudo env PATH=... systemctl enable ...` command, copy and run that exact command so PM2 starts automatically on boot.

---

## 3. Verification (WSL, Browser, and Stop/Start)

1. **Test ports from WSL**
   ```bash
   curl -I --max-time 8 [http://54.211.106.90:5173/](http://54.211.106.90:5173/)
   curl -i --max-time 8 [http://54.211.106.90:4000/api/conditions](http://54.211.106.90:4000/api/conditions)
   ```
   * Both should return `200 OK` without timing out.

2. **Test end-to-end in the browser**
   * Open `http://54.211.106.90:5173/` and press `Ctrl+Shift+R` (or `Cmd+Shift+R`) to bypass stale cached bundles.
   * Open **DevTools (`F12`) → Network** and trigger a fetch—verify requests target `http://54.211.106.90:4000/...` and succeed with `200 OK`.

3. **Test Stop / Start persistence**
   * In the EC2 Console, stop `rx-check-ai`, wait until **Stopped**, then start it again.
   * Confirm the public IP remains `54.211.106.90` and both services come back `online` automatically without manual commands.

---

## 4. Deploying Future Updates

Pushing changes to Git does **not** automatically update EC2. To push updates live:

```bash
ssh -i /path/to/your-key.pem ubuntu@54.211.106.90
cd ~/rx_check_ai && git pull
cd ~/rx_check_ai/frontend && npm run build
pm2 restart all && pm2 save
```

* Hard-refresh `http://54.211.106.90:5173/` (`Ctrl+Shift+R`) in the browser after deploying frontend changes.