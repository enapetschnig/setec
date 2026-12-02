-- Odoo-Import (02.12.2026, Christoph: „keine Größensperre“): Die globale Grenze
-- des Speichers steigt von 50 MB auf 5 GB (Projekt-Einstellung, Management-API —
-- steht nicht in SQL). Damit nur „projekt-dateien“ (Dokumentenbaum, Videos,
-- große Pläne) mehr darf, bekommen die übrigen Buckets ohne eigene Grenze die
-- alten 50 MB fest.
update storage.buckets set file_size_limit = 52428800
 where file_size_limit is null and id <> 'projekt-dateien';
