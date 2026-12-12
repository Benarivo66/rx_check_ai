Copyright (c) 2026 Anthony Izekor. All rights reserved.

# rx_check_ai
- https://gemini.google.com/app/7957239ae44b5b91?utm_source=app_launcher&utm_medium=owned&utm_campaign=base_all

# challenges
1. How to handle multiple names that refer to the same disease
2. Clean data and remove interference with the vector
3. How to differentiate disease from other headings
4. Which ai apikey to use and why
5. Returning the right response
6. model currently experiencing high demands
7. Expanded Query is coming from Gemini's built in knowledge, not from my pdf

# Tests
1. Test with disease with exact heading with both non-drug and drug treatment e.g Cardiac Arrhythmias
2. Test with disease with exact heading with only drug treatment e.g Thyrotoxicosis
3. Test with disease with alternative names e.g Hypertension/high blood pressure, Hyperlipidaemia/high cholesterol, Cardiac Arrhythmias/irregular heartbeat or dysrhythmias, Pulmonary Oedema/fluid in the lungs or lungs congestion, syncope (fainting)/passing out or blacking out etc
4. Testing with a disease that does not exist in the document

# Disease List Covered
Acute Coronary Syndrome, Cardiac Arrhythmias, Cardiomyopathies, Chronic Stable Angina (Angina Pectoris), Congenital Heart Disease, Coronary Artery Disease, Deep Venous Thrombosis, Heart Failure, Hyperlipidaemia, Hypertension, Infective Endocarditis, Myocarditis, Pericarditis, Peripheral Vascular Disease, Pulmonary Oedema, Rheumatic Fever, Rheumatic Heart Disease, Dizziness, Headaches, Migraine, Meningitis, Parkinsonism, Seizures/Epilepsies, Stroke, Syncope (Fainting), The Paralysed Patient, The Unconscious Patient, Acute Necrotizing Ulcerative Gingivitis, Acute Peri-apical Abscess, Alveolar Osteitis (Dry Socket), Ankylosis, Cellulitis, Dental Caries, Developmental Defects, Gingival Abscess, Juvenile Periodontitis, Neoplasms of the salivary gland, Oral Thrush (Candidiasis), Osteoarthritis, Pericoronitis, Periodontitis, Plaque-Induced Gingivitis, Pulpitis, Recurrent Aphthous Stomatitis (RAS), Rheumatoid Arthritis, Salivary Gland Diseases, Sublingual Sialadenitis, Temporomandibular Joint Disorders, Trauma, Xerostomia (Dry Mouth), Acute Otitis Media, Adenoid Diseases, Chronic Otitis Media, Epistaxis, Foreign Bodies in the Airways, Foreign Bodies in the Ear, Foreign Bodies in the Nose and Rhinoliths, Foreign Body Impaction, Mastoiditis, Nasal Allergy, Otitis Externa, Peritonsillar Abscess (Quinsy), Pharyngitis (Sore Throat), Sinusitis, Tonsillitis, Vertigo, Wax in the Ear, Cushings Syndrome, Diabetes Mellitus, Diabetic Foot Problems, Diabetes in Pregnancy, Obesity, Hypothyroidism (Myxoedema), Thyrotoxicosis.

# Deal with using .pem key from C drive in WSL
1.Create a Local SSH Folder in WSL:1 min.Open your WSL terminal and run mkdir -p ~/.ssh && chmod 700 ~/.ssh.Verification: Running ls -ld ~/.ssh shows drwx------ owned by your WSL user.2.Copy the .pem Key from /mnt/c to ~/.ssh:1 min.Copy the file from its Windows path (for example C:\Users\<YourName>\Downloads\my-key.pem becomes /mnt/c/Users/<YourName>/Downloads/my-key.pem):cp /mnt/c/Users/<YourName>/Downloads/<your-key>.pem ~/.ssh/<your-key>.pemVerification: Running ls -l ~/.ssh/<your-key>.pem confirms the file exists inside ~/.ssh/.3.Lock Down Key Permissions:1 min.Run chmod 400 ~/.ssh/<your-key>.pem.Verification: Running ls -l ~/.ssh/<your-key>.pem shows -r-------- (400 permissions).4.Connect to Your EC2 Instance:1 min.Run ssh -i ~/.ssh/<your-key>.pem ubuntu@<EC2_PUBLIC_IP> (type yes if prompted on first connect).Verification: Your terminal prompt changes to ubuntu@ip-...:~$.