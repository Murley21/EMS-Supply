"""
Builds src/data/ems-ndc.json: EMS-relevant drug packages from the FDA's public NDC directory.
Usage:  curl -O https://download.open.fda.gov/drug/ndc/drug-ndc-0001-of-0001.json.zip && unzip it
        python3 scripts/build-ems-ndc.py drug-ndc-0001-of-0001.json src/data/ems-ndc.json
Each package: 10-digit NDC (no dashes) -> [ndc, generic, brand, labeler, form, [[ingredient, strength]], unit]
"""
import json, re, sys
EMS = ['adenosine','amiodarone','aspirin','atropine','calcium chloride','calcium gluconate','dexamethasone','dextrose','diphenhydramine','epinephrine','etomidate','fentanyl','glucagon','haloperidol','hydromorphone','ipratropium','albuterol','ketamine','ketorolac','labetalol','lidocaine','magnesium sulfate','methylprednisolone','metoprolol','midazolam','morphine','naloxone','nitroglycerin','ondansetron','oxytocin','promethazine','rocuronium','succinylcholine','sodium bicarbonate','tranexamic acid','vecuronium','droperidol','diltiazem','norepinephrine','dopamine','lorazepam','diazepam','famotidine','acetaminophen','furosemide','hydroxocobalamin','pralidoxime','phenylephrine','sodium chloride','lactated ringer','glucose','terbutaline','vasopressin','esmolol','procainamide','verapamil','thiamine','nalbuphine','butorphanol','meperidine','methylene blue','cefazolin','ceftriaxone','metoclopramide','prochlorperazine','hydralazine','enalaprilat','nicardipine','propofol','dexmedetomidine','phenobarbital','levetiracetam','fosphenytoin','phenytoin','magnesium','potassium chloride','heparin','alteplase','tenecteplase','clopidogrel','ticagrelor','nitrous oxide','activated charcoal','sterile water','sodium citrate','bupivacaine','methocarbamol','ziprasidone','olanzapine','ketorolac','ibuprofen','oxymetazoline','racepinephrine','levalbuterol','glycopyrrolate','neostigmine','sugammadex','cyanokit','sodium thiosulfate','sodium nitrite','flumazenil','digoxin','isoproterenol','dobutamine','milrinone','tetracaine','proparacaine']
d = json.load(open(sys.argv[1]))['results']
out = {}
def norm(s): return re.sub(r'\s+',' ',s or '').strip()
for p in d:
    ings = p.get('active_ingredients') or []
    names = ' '.join(i.get('name','') for i in ings).lower() + ' ' + (p.get('generic_name') or '').lower()
    if not any(re.search(r'\b'+re.escape(e)+r'\b', names) for e in EMS): continue
    if p.get('product_type') not in ('HUMAN PRESCRIPTION DRUG','HUMAN OTC DRUG'): continue
    routes = [r.lower() for r in (p.get('route') or [])]
    OKR = {'intravenous','intramuscular','subcutaneous','intraosseous','respiratory (inhalation)','nasal','sublingual','endotracheal','intradermal','intravascular','intracardiac','infiltration','buccal','epidural','perineural'}
    oral_ok = re.search(r'\b(aspirin|ondansetron|glucose|dextrose|activated charcoal|clopidogrel|ticagrelor)\b', names)
    if not (set(routes) & OKR or ('oral' in routes and oral_ok)): continue
    if 'aspirin' in names and 'oral' in routes and not any('81' in (i.get('strength') or '') for i in ings): continue
    for pk in p.get('packaging') or []:
      desc = norm(pk.get('description'))
      # each level of the package: "25 VIAL in 1 CARTON (60505-6130-5) / 2 mL in 1 VIAL, SINGLE-USE (60505-6130-0)"
      levels = [x.strip() for x in desc.split('/')]
      codes = {}
      for lv in levels:
          m = re.search(r'\((\d+-\d+-\d+)\)\s*$', lv)
          if m: codes.setdefault(m.group(1), lv)
      codes.setdefault(pk.get('package_ndc',''), levels[0])  # the package code itself = outermost level
      for ndc, lv in codes.items():
        digits = ndc.replace('-','')
        if len(digits) != 10: continue
        inner = re.sub(r'\s*\(\d+-\d+-\d+\)\s*$','',lv).strip()
        out[digits] = [ndc, norm(p.get('generic_name')).title(), norm(p.get('brand_name')), norm(p.get('labeler_name')), (p.get('dosage_form') or '').lower(), [[i['name'].title(), i.get('strength','')] for i in ings], inner]
meta = json.load(open(sys.argv[1]))['meta']
json.dump({'source': 'openFDA NDC directory (public domain), https://open.fda.gov/apis/drug/ndc/', 'fdaLastUpdated': meta.get('last_updated'), 'note': 'EMS-relevant drugs only; regenerate with scripts/build-ems-ndc.py. FDA: data unvalidated, do not rely on it for medical care.', 'packages': out}, open(sys.argv[2],'w'), separators=(',',':'))
print(len(out))
print(out.get('6050561300'))
