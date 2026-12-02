-- Dokumentenbaum (Wunsch SETEC 02.12.2026, „wie in TAIFUN“):
-- Fotos und Dokumente hängen jetzt auch direkt am Kontakt oder an der Anlage —
-- nicht nur am Projekt/Regiebericht. Im Kontakt steht der Baum
-- Kunde → Anlagen → Projekte. Dieselbe Tabelle `dateien`, derselbe Speicher
-- `projekt-dateien` (Pfade `kunde/<id>/…`, `anlage/<id>/…`).
--   ordner   = Unterordner (z. B. Projektname aus dem Odoo-ZIP)
--   nur_chef = Monteure sehen Zeile und Datei nicht
-- Rückwärtsverträglich: nur neue, nullable Spalten bzw. mit Standardwert.

alter table public.dateien
  add column if not exists kunde_id uuid references public.kunden(id) on delete set null,
  add column if not exists anlage_id uuid references public.anlagen(id) on delete set null,
  add column if not exists ordner text,
  add column if not exists nur_chef boolean not null default false;

create index if not exists dateien_kunde_id_idx on public.dateien (kunde_id) where kunde_id is not null;
create index if not exists dateien_anlage_id_idx on public.dateien (anlage_id) where anlage_id is not null;

alter table public.dateien drop constraint if exists dateien_projekt_oder_regie;
alter table public.dateien add constraint dateien_haengt_an
  check (projekt_id is not null or regiebericht_id is not null or kunde_id is not null or anlage_id is not null);

-- Anlage gelöscht → ihre Dateien bleiben beim Kunden (Ordner = Name der Anlage);
-- ohne Kunden → verständlich ablehnen statt still verwaister Dateien
create or replace function public.anlage_dateien_umhaengen() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.dateien where anlage_id = old.id
              and projekt_id is null and regiebericht_id is null and kunde_id is null) then
    if old.kunde_id is null then
      raise exception 'Die Anlage hat noch Fotos/Dokumente — erst dort löschen oder einem Kunden zuordnen.';
    end if;
    update public.dateien
       set kunde_id = old.kunde_id,
           ordner = coalesce(nullif(btrim(ordner), ''), old.bezeichnung)
     where anlage_id = old.id and projekt_id is null and regiebericht_id is null and kunde_id is null;
  end if;
  return old;
end $$;
revoke execute on function public.anlage_dateien_umhaengen() from public, anon, authenticated;
drop trigger if exists anlagen_dateien_umhaengen on public.anlagen;
create trigger anlagen_dateien_umhaengen before delete on public.anlagen
  for each row execute function public.anlage_dateien_umhaengen();

-- Kontakt gelöscht, aber noch Dateien nur am Kontakt → ablehnen (sonst verwaist)
create or replace function public.kunde_dateien_schutz() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.dateien where kunde_id = old.id
              and projekt_id is null and regiebericht_id is null and anlage_id is null) then
    raise exception 'Der Kontakt hat noch Fotos/Dokumente — erst unter „Dokumente & Fotos“ löschen.';
  end if;
  return old;
end $$;
revoke execute on function public.kunde_dateien_schutz() from public, anon, authenticated;
drop trigger if exists kunden_dateien_schutz on public.kunden;
create trigger kunden_dateien_schutz before delete on public.kunden
  for each row execute function public.kunde_dateien_schutz();

-- „Nur für den Chef“: Zeile …
drop policy if exists dateien_nur_chef on public.dateien;
create policy dateien_nur_chef on public.dateien as restrictive for select to authenticated
  using (not nur_chef or (select public.ist_chef()));

-- … und Datei im Speicher (die Leseregel des Buckets gibt sonst jedem Aktiven frei) — im ganzen
-- Bucket, weil eine verschobene Projekt-Datei ihren Pfad behält.
-- security definer: die Zeile selbst ist für den Monteur ja unsichtbar.
create or replace function public.datei_nur_chef(p_pfad text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.dateien where pfad = p_pfad and nur_chef)
$$;
revoke execute on function public.datei_nur_chef(text) from public, anon;
grant execute on function public.datei_nur_chef(text) to authenticated;

drop policy if exists dateien_nur_chef_speicher on storage.objects;
create policy dateien_nur_chef_speicher on storage.objects as restrictive for select to authenticated
  using (case when bucket_id = 'projekt-dateien'
    then (select public.ist_chef()) or not public.datei_nur_chef(name)
    else true end);

notify pgrst, 'reload schema';
