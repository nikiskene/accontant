-- Run this entire file in the Samly Supabase SQL editor after 094.
-- Adds rates, trip allowance support, and the owner-selected FZCO company policy.
-- Existing trips, expense entries, and ledger postings are not recalculated or changed.
begin;
create table if not exists public.austrian_travel_rates (
 rate_key text primary key,label text not null,daily numeric(8,2) not null,nightly numeric(8,2) not null,
 source_url text not null,verified_on date not null default '2026-12-02',
 valid_from date not null default '2025-01-01',valid_until date not null default '2026-12-31'
);
alter table public.austrian_travel_rates enable row level security;
drop policy if exists travel_rates_read on public.austrian_travel_rates;
create policy travel_rates_read on public.austrian_travel_rates for select to authenticated using(true);
revoke all on public.austrian_travel_rates from anon,authenticated;
grant select on public.austrian_travel_rates to authenticated;
insert into public.austrian_travel_rates(rate_key,label,daily,nightly,source_url) values
('AT','Austria / Österreich',30,17,'https://www.usp.gv.at/themen/steuern-finanzen/steuerliche-gewinnermittlung/weitere-informationen-zur-steuerlichen-gewinnermittlung/betriebseinnahmen-und-ausgaben/reisekosten.html'),
('albanien','Albanien',27.9,20.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('belarus','Belarus',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('belgien','Belgien',35.3,22.7,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('belgien-brussel','Belgien / Brüssel',41.4,32.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('bosnien-und-herzegowina','Bosnien und Herzegowina',31.0,23.3,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('bulgarien','Bulgarien',31.0,22.7,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('danemark','Dänemark',41.4,41.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('deutschland','Deutschland',35.3,27.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('deutschland-grenzorte','Deutschland / Grenzorte',30.7,18.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('estland','Estland',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('finnland','Finnland',41.4,41.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('frankreich','Frankreich',32.7,24.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('frankreich-paris-und-straburg','Frankreich / Paris und Straßburg',35.8,32.7,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('griechenland','Griechenland',28.6,23.3,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('grobritannien-und-nordirland','Großbritannien und Nordirland',36.8,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('grobritannien-und-nordirland-london','Großbritannien und Nordirland / London',41.4,41.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('irland','Irland',36.8,33.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('island','Island',37.9,31.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('italien','Italien',35.8,27.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('italien-rom-und-mailand','Italien / Rom und Mailand',40.6,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('italien-grenzorte','Italien / Grenzorte',30.7,18.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('jugoslawien','Jugoslawien',31.0,23.3,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('kroatien','Kroatien',31.0,23.3,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('lettland','Lettland',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('liechtenstein','Liechtenstein',30.7,18.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('litauen','Litauen',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('luxemburg','Luxemburg',35.3,22.7,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('malta','Malta',30.1,30.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('moldau','Moldau',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('niederlande','Niederlande',35.3,27.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('norwegen','Norwegen',42.9,41.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('polen','Polen',32.7,25.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('portugal','Portugal',27.9,22.7,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('rumanien','Rumänien',36.8,27.3,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('russische-foderation','Russische Föderation',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('russische-foderation-moskau','Russische Föderation / Moskau',40.6,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('schweden','Schweden',42.9,41.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('schweiz','Schweiz',36.8,32.7,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('schweiz-grenzorte','Schweiz / Grenzorte',30.7,18.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('slowakei','Slowakei',27.9,15.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('slowakei-preburg','Slowakei / Preßburg',31.0,24.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('slowenien','Slowenien',31.0,23.3,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('slowenien-grenzorte','Slowenien / Grenzorte',27.9,15.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('spanien','Spanien',34.2,30.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('tschechien','Tschechien',31.0,24.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('tschechien-grenzorte','Tschechien / Grenzorte',27.9,15.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('turkei','Türkei',31.0,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('ukraine','Ukraine',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('ungarn','Ungarn',26.6,26.6,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('ungarn-budapest','Ungarn / Budapest',31.0,26.6,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('ungarn-grenzorte','Ungarn / Grenzorte',26.6,18.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('zypern','Zypern',28.6,30.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('agypten','Ägypten',37.9,41.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('algerien','Algerien',41.4,27.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('angola','Angola',43.6,41.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('athiopien','Äthiopien',37.9,41.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('benin','Benin',36.2,26.6,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('burkina-faso','Burkina Faso',39.2,21.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('burundi','Burundi',37.9,37.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('cote-divoire','Côte d’Ivoire',39.2,32.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('demokratische-republik-kongo','Demokratische Republik Kongo',47.3,33.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('dschibuti','Dschibuti',45.8,47.3,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('gabun','Gabun',45.8,39.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('gambia','Gambia',43.6,30.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('ghana','Ghana',43.6,30.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('guinea','Guinea',43.6,30.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('kamerun','Kamerun',45.8,25.3,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('kap-verde','Kap Verde',27.9,19.6,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('kenia','Kenia',34.9,32.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('liberia','Liberia',39.2,41.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('libyen','Libyen',43.6,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('madagaskar','Madagaskar',36.4,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('malawi','Malawi',32.7,32.7,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('mali','Mali',39.2,31.2,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('marokko','Marokko',32.7,21.8,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('mauretanien','Mauretanien',33.8,31.2,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('mauritius','Mauritius',36.4,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('mosambik','Mosambik',43.6,41.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('namibia','Namibia',34.9,34.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('niger','Niger',39.2,21.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('nigeria','Nigeria',39.2,34.2,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('republik-kongo','Republik Kongo',39.2,26.8,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('ruanda','Ruanda',37.9,37.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('sambia','Sambia',37.1,34.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('senegal','Senegal',49.3,31.2,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('seychellen','Seychellen',36.4,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('sierra-leone','Sierra Leone',43.6,34.2,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('simbabwe','Simbabwe',37.1,34.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('somalia','Somalia',32.7,29.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('sudafrika','Südafrika',34.9,34.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('sudan','Sudan',43.6,41.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('tansania','Tansania',43.6,32.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('togo','Togo',36.2,26.6,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('tschad','Tschad',36.2,26.6,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('tunesien','Tunesien',36.2,29.2,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('uganda','Uganda',41.4,32.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('zentralafrikanische-republik','Zentralafrikanische Republik',39.2,29.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('argentinien','Argentinien',33.1,47.3,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('bahamas','Bahamas',48.0,30.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('barbados','Barbados',51.0,43.6,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('bolivien','Bolivien',26.6,25.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('brasilien','Brasilien',33.1,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('chile','Chile',37.5,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('costa-rica','Costa Rica',31.8,31.8,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('dominikanische-republik','Dominikanische Republik',39.2,43.6,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('ecuador','Ecuador',26.6,21.6,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('el-salvador','El Salvador',31.8,26.2,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('guatemala','Guatemala',31.8,31.8,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('guyana','Guyana',39.2,34.2,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('haiti','Haiti',39.2,27.7,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('honduras','Honduras',31.8,27.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('jamaika','Jamaika',47.1,47.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('kanada','Kanada',41.0,34.2,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('kolumbien','Kolumbien',33.1,35.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('kuba','Kuba',54.1,27.7,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('mexiko','Mexiko',41.0,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('nicaragua','Nicaragua',31.8,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('niederlandische-antillen','Niederländische Antillen',43.6,27.7,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('panama','Panama',43.6,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('paraguay','Paraguay',33.1,25.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('peru','Peru',33.1,25.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('suriname','Suriname',39.2,25.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('trinidad-und-tobago','Trinidad und Tobago',51.0,43.6,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('uruguay','Uruguay',33.1,25.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('usa','USA',52.3,42.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('usa-new-york-und-washington','USA / New York und Washington',65.4,51.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('venezuela','Venezuela',39.2,35.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('afghanistan','Afghanistan',31.8,27.7,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('armenien','Armenien',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('aserbaidschan','Aserbaidschan',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('bahrain','Bahrain',54.1,37.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('bangladesch','Bangladesch',31.8,34.2,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('brunei','Brunei',33.1,42.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('china','China',35.1,30.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('georgien','Georgien',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('hongkong','Hongkong',46.4,37.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('indien','Indien',31.8,39.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('indonesien','Indonesien',39.2,32.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('irak','Irak',54.1,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('iran','Iran',37.1,29.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('israel','Israel',37.1,32.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('japan','Japan',65.6,42.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('jemen','Jemen',54.1,37.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('jordanien','Jordanien',37.1,32.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('kambodscha','Kambodscha',31.4,31.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('kasachstan','Kasachstan',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('katar','Katar',54.1,37.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('kirgisistan','Kirgisistan',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('korea-demokratische-volksrepublik','Korea, Demokratische Volksrepublik',32.5,32.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('korea-republik','Korea, Republik',45.3,32.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('kuwait','Kuwait',54.1,37.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('laos','Laos',31.4,31.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('libanon','Libanon',31.8,35.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('malaysia','Malaysia',43.6,45.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('mongolei','Mongolei',29.4,29.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('myanmar','Myanmar',29.4,29.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('nepal','Nepal',31.8,34.2,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('oman','Oman',54.1,37.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('pakistan','Pakistan',27.7,25.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('philippinen','Philippinen',32.5,32.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('saudi-arabien','Saudi-Arabien',54.1,37.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('singapur','Singapur',43.6,44.7,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('sri-lanka','Sri Lanka',31.8,32.7,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('syrien','Syrien',32.7,29.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('tadschikistan','Tadschikistan',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('taiwan','Taiwan',39.2,37.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('thailand','Thailand',39.2,42.1,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('turkmenistan','Turkmenistan',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('usbekistan','Usbekistan',36.8,31.0,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('vereinigte-arabische-emirate','Vereinigte Arabische Emirate',54.1,37.5,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('vietnam','Vietnam',31.4,31.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('australien','Australien',47.3,39.9,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02'),
('neuseeland','Neuseeland',32.5,36.4,'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02')on conflict(rate_key) do update set label=excluded.label,daily=excluded.daily,nightly=excluded.nightly,source_url=excluded.source_url,verified_on=excluded.verified_on;
alter table public.trips add column if not exists allowance_inputs jsonb not null default '{}',
 add column if not exists allowance_snapshot jsonb not null default '{}';
alter table public.trip_expenses add column if not exists allowance_kind text,
 add column if not exists expense_category text not null default 'other';
create unique index if not exists trip_expenses_one_allowance_kind on public.trip_expenses(trip_id,allowance_kind) where allowance_kind is not null;

create table if not exists public.trip_travel_policies (
 workspace_id uuid primary key references public.workspaces(id),daily_uae_gcc numeric(10,2) not null,
 daily_international numeric(10,2) not null,effective_from date not null,approved_on date not null,policy_text text not null,
 check(daily_uae_gcc>=0 and daily_international>=0)
);
alter table public.trip_travel_policies enable row level security;
drop policy if exists travel_policy_read on public.trip_travel_policies;
create policy travel_policy_read on public.trip_travel_policies for select to authenticated using(public.is_workspace_member(workspace_id));
drop policy if exists travel_policy_admin on public.trip_travel_policies;
create policy travel_policy_admin on public.trip_travel_policies for all to authenticated using(public.can_admin(workspace_id)) with check(public.can_admin(workspace_id));
revoke all on public.trip_travel_policies from anon,authenticated;
grant select,insert,update on public.trip_travel_policies to authenticated;
-- Owner selected these company rates on 2 December 2026; no rates are imposed on other companies.
insert into public.trip_travel_policies(workspace_id,daily_uae_gcc,daily_international,effective_from,approved_on,policy_text)
select id,400,600,'2026-12-02','2026-12-02',
 'MD meals and incidentals: AED 400 per 24 hours within UAE/GCC (AE,SA,BH,KW,OM,QA), AED 600 elsewhere; partial periods prorated by actual hours. Flights and hotels reimbursed separately at documented actual business cost. Deduct separately provided meals/incidentals; no duplicate claims. Business purpose and arm’s-length owner remuneration must be supported. Company policy, not a statutory tax rate.'
from public.workspaces where id='fb3a9c15-a7b2-4c57-b7d5-24e6d104eca9' and country='AE' and legal_name='IACy International FZCO'
on conflict(workspace_id) do nothing;

-- Computes an unposted estimate. Eligibility and expense classification are confirmed separately.
create or replace function public.calculate_trip_allowances(p_country text,p_start date,p_end date,p_inputs jsonb,p_policy jsonb default '{}')
returns jsonb language plpgsql stable security invoker set search_path=public as $$
declare rate public.austrian_travel_rates%rowtype; a timestamptz;b timestamptz;hours numeric;remaining numeric;
 units numeric;amount numeric:=0;day_amount numeric;block_hours numeric;i integer:=0;prior integer;
 meals integer;night_count integer;night_total numeric:=0;details jsonb:='[]';full_rate numeric;eligible boolean;
begin
 if p_country='AE' then
  if p_start is null or p_end is null or extract(year from p_start)<>extract(year from p_end) then return jsonb_build_object('state','needs_review','currency','AED','total',0,'note','Use valid dates and split trips across calendar years before claiming allowances.');end if;
  if p_policy='{}' or p_start<(p_policy->>'effective_from')::date then return jsonb_build_object('state','actual_expenses','currency','AED','total',0,'note','No applicable company per-diem policy. Record actual business expenses.');end if;
  if p_inputs->>'region' is null or p_inputs->>'region' not in('uae_gcc','international') then return jsonb_build_object('state','needs_details','currency','AED','total',0,'note','Choose UAE/GCC or international destination.');end if;
  full_rate:=(p_policy->>case when p_inputs->>'region'='uae_gcc' then 'daily_uae_gcc' else 'daily_international' end)::numeric;
  if nullif(p_inputs->>'departure','') is null or nullif(p_inputs->>'return','') is null then return jsonb_build_object('state','needs_details','currency','AED','daily_rate',full_rate,'total',0,'note','Enter actual departure and return times in Dubai time.');end if;
  a:=(p_inputs->>'departure')::timestamp at time zone 'Asia/Dubai';b:=(p_inputs->>'return')::timestamp at time zone 'Asia/Dubai';
  if b<=a or b-a>interval '366 days' or (a at time zone 'Asia/Dubai')::date<p_start or (b at time zone 'Asia/Dubai')::date>p_end then raise exception 'Enter valid allowance times within the trip dates (Dubai time)';end if;
  hours:=extract(epoch from b-a)/3600;
  amount:=round(full_rate*hours/24,2);
  day_amount:=coalesce((p_inputs->>'provided_costs_deduction')::numeric,0);
  if day_amount<0 or day_amount>amount then raise exception 'Provided-cost deduction must be between zero and the allowance';end if;
  eligible:=coalesce((p_inputs->>'eligible_business_trip')::boolean,false);
  return jsonb_build_object('regime','FZCO MD company policy','state',case when eligible then 'draft' else 'needs_eligibility' end,
   'currency','AED','daily_rate',full_rate,'nightly_rate',null,'daily_total',case when eligible then amount-day_amount else 0 end,'nightly_total',0,
   'total',case when eligible then amount-day_amount else 0 end,'hours',hours,'destination',p_inputs->>'region','policy',p_policy,
   'note','Company-policy meals and incidentals, prorated by actual hours. Flights and hotels are separate actual expenses. No statutory tax rate or automatic input VAT claim.');
 end if;
 if p_country is distinct from 'AT' then return jsonb_build_object('state','unsupported','total',0,'note','No verified travel-allowance rules for this company country.');end if;
 select * into rate from public.austrian_travel_rates where rate_key=p_inputs->>'rate_key';
 if not found then return jsonb_build_object('state','needs_details','currency','EUR','total',0,'note','Choose the destination country or special city rate.');end if;
 if p_start is null or p_end is null or extract(year from p_start)<>extract(year from p_end) or p_start<rate.valid_from or p_end>rate.valid_until then
  return jsonb_build_object('state','needs_review','currency','EUR','total',0,'note','These rates are verified for 2025–2026. Verify the rate for this trip year before claiming.');end if;
 if nullif(p_inputs->>'departure','') is null or nullif(p_inputs->>'return','') is null then
  return jsonb_build_object('state','needs_details','currency','EUR','daily_rate',rate.daily,'nightly_rate',rate.nightly,'total',0,'note','Add actual departure and return times to calculate allowances.');end if;
 a:=(p_inputs->>'departure')::timestamp at time zone 'Europe/Vienna';b:=(p_inputs->>'return')::timestamp at time zone 'Europe/Vienna';
 if b<=a or b-a>interval '366 days' then raise exception 'Enter a valid trip duration of at most 366 days';end if;
 if (a at time zone 'Europe/Vienna')::date<p_start or (b at time zone 'Europe/Vienna')::date>p_end then raise exception 'Allowance times must fall within the trip dates (Austrian local time)';end if;
 hours:=extract(epoch from b-a)/3600;remaining:=hours;
 prior:=coalesce((p_inputs->>'prior_days_at_location')::integer,0);
 if prior<0 or prior>366 then raise exception 'Prior days must be between 0 and 366';end if;
 eligible:=coalesce((p_inputs->>'eligible_business_trip')::boolean,false);
 if jsonb_typeof(coalesce(p_inputs->'meals','[]'))<>'array' then raise exception 'Meals must be a list of counts by 24-hour period';end if;
 if exists(select 1 from jsonb_array_elements(coalesce(p_inputs->'meals','[]')) m where m::text not in('0','1','2')) or jsonb_array_length(coalesce(p_inputs->'meals','[]'))>ceil(hours/24) then raise exception 'Enter 0, 1 or 2 provided meals per travel period';end if;
 while remaining>0 loop
  block_hours:=least(24,remaining);units:=case when hours<=3 then 0 else least(12,ceil(block_hours))/12 end;
  full_rate:=case when prior+i>=case when p_inputs->>'visit_pattern'='irregular' then 15 else 5 end or coalesce((p_inputs->>'established_location')::boolean,false)
    then case when rate.rate_key='AT' then 0 else greatest(rate.daily-45,0) end else rate.daily end;
  meals:=coalesce((p_inputs#>>array['meals',i::text])::integer,0);
  if meals<0 or meals>2 then raise exception 'Provided lunches/dinners must be 0, 1 or 2 per period';end if;
  day_amount:=case when rate.rate_key='AT' then greatest(0,round(full_rate*units,2)-meals*rate.daily/2)
   when meals=2 then least(round(full_rate*units,2),round(rate.daily/3,2)) else round(full_rate*units,2) end;
  if not eligible then day_amount:=0;end if;
  amount:=amount+day_amount;details:=details||jsonb_build_object('period',i+1,'hours',block_hours,'units',units,'provided_meals',meals,'amount',day_amount);
  remaining:=remaining-block_hours;i:=i+1;
 end loop;
 night_count:=coalesce((p_inputs->>'nights')::integer,0);
 if night_count<0 or night_count>p_end-p_start then raise exception 'Overnight count must be between zero and the nights in the trip';end if;
 if p_inputs->>'lodging_mode'='flat_rate' and coalesce((p_inputs->>'overnight_costs_confirmed')::boolean,false) and eligible then night_total:=rate.nightly*night_count;end if;
 return jsonb_build_object('regime','Austrian business travel','state',case when eligible then 'draft' else 'needs_eligibility' end,
  'currency','EUR','rate_key',rate.rate_key,'destination',rate.label,'daily_rate',rate.daily,'nightly_rate',rate.nightly,
  'daily_total',amount,'nightly_total',night_total,'total',amount+night_total,'periods',details,
  'source_url',rate.source_url,'verified_on',rate.verified_on,'note','Draft allowance: confirm business purpose, distance, prior visits, provided meals and actual overnight costs. For foreign travel, times represent the period abroad; split different destination rates. No input VAT is claimed automatically.');
end $$;

create or replace function public.refresh_trip_allowance_snapshot()
returns trigger language plpgsql security definer set search_path=public as $$
declare country text;policy jsonb;
begin
 if tg_op='UPDATE' and (new.allowance_inputs is distinct from old.allowance_inputs or new.start_date is distinct from old.start_date or new.end_date is distinct from old.end_date or new.workspace_id is distinct from old.workspace_id) then
  if old.status<>'draft' then raise exception 'Submitted/filed trip allowances cannot be changed';end if;
  if exists(select 1 from public.trip_expenses where trip_id=old.id and allowance_kind is not null) then raise exception 'Remove the draft allowance entries before changing allowance inputs or trip dates';end if;
 end if;
 select w.country into country from public.workspaces w where w.id=new.workspace_id;
 select to_jsonb(p) into policy from public.trip_travel_policies p where p.workspace_id=new.workspace_id;
 new.allowance_snapshot:=public.calculate_trip_allowances(country,new.start_date,new.end_date,new.allowance_inputs,coalesce(policy,'{}'));
 return new;
end $$;
drop trigger if exists trips_allowance_snapshot on public.trips;
create trigger trips_allowance_snapshot before insert or update of allowance_inputs,allowance_snapshot,start_date,end_date,workspace_id on public.trips
 for each row execute function public.refresh_trip_allowance_snapshot();

create or replace function public.save_trip_allowances(p_trip_id uuid,p_inputs jsonb,p_confirm boolean default false,p_account_id uuid default null,p_vat_code_id uuid default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare trip public.trips%rowtype;snapshot jsonb;kind text;amount numeric;
begin
 select * into trip from public.trips where id=p_trip_id for update;
 if not found then raise exception 'Trip not found';end if;
 if auth.uid() is null or not coalesce(public.can_write(trip.workspace_id),false) then raise exception 'Not authorized';end if;
 if trip.status<>'draft' then raise exception 'Only draft trips can be changed';end if;
 if exists(select 1 from public.trip_expenses where trip_id=trip.id and allowance_kind is not null and (status<>'draft' or transaction_id is not null)) then raise exception 'Allowance entries are already submitted or posted';end if;
 delete from public.trip_expenses where trip_id=trip.id and allowance_kind is not null;
 update public.trips set allowance_inputs=coalesce(p_inputs,'{}') where id=trip.id returning allowance_snapshot into snapshot;
 if p_confirm then
  if snapshot->>'state'<>'draft' then raise exception 'Complete the allowance details and eligibility confirmation first';end if;
  if nullif(trim(trip.purpose),'') is null then raise exception 'Record the business purpose before confirming allowances';end if;
  if not exists(select 1 from public.accounts where id=p_account_id and workspace_id=trip.workspace_id and is_active and type='expense') then raise exception 'Choose an active expense account in this company';end if;
  if not exists(select 1 from public.vat_codes where id=p_vat_code_id and workspace_id=trip.workspace_id and vat_rate=0 and applies_to in('purchases','both')) then raise exception 'Choose a zero-VAT purchase classification; input VAT needs separate review';end if;
  if (snapshot->>'nightly_total')::numeric>0 and exists(select 1 from public.trip_expenses where trip_id=trip.id and allowance_kind is null and expense_category='accommodation') then raise exception 'Hotel receipts already exist. Use actual lodging costs instead of also claiming the overnight flat rate';end if;
  if snapshot->>'currency'='AED' and exists(select 1 from public.trip_expenses where trip_id=trip.id and allowance_kind is null and expense_category in('meals','incidentals')) then raise exception 'Meal or incidental receipts already exist. Use actuals or remove the overlapping claims before applying per diem';end if;
  foreach kind in array array['daily','nightly'] loop
   amount:=(snapshot->>(kind||'_total'))::numeric;
   if amount>0 then
    insert into public.trip_expenses(workspace_id,trip_id,expense_date,merchant,description,gross_amount,currency,status,account_id,vat_code_id,allowance_kind,expense_category)
    values(trip.workspace_id,trip.id,trip.end_date,'Travel allowance',case when kind='daily' then 'Daily allowance (Taggeld)' else 'Overnight allowance (Nächtigungsgeld)' end||' — '||(snapshot->>'destination'),amount,snapshot->>'currency','draft',p_account_id,p_vat_code_id,kind,'allowance');
   end if;
  end loop;
 end if;
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details)
 values(trip.workspace_id,'trip',trip.id,case when p_confirm then 'allowances_confirmed' else 'allowances_saved' end,auth.uid(),snapshot);
 return snapshot;
end $$;

-- Atomic UI entry point: create the trip and add its reviewed draft allowances together.
create or replace function public.create_trip_with_allowances(p_workspace_id uuid,p_name text,p_purpose text,p_destination text,p_start_date date,p_end_date date,p_inputs jsonb,p_account_id uuid default null,p_vat_code_id uuid default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare trip_id uuid;result jsonb;
begin
 if auth.uid() is null or not coalesce(public.can_write(p_workspace_id),false) then raise exception 'Not authorized';end if;
 if nullif(trim(p_name),'') is null or p_start_date is null or p_end_date is null or p_end_date<p_start_date then raise exception 'Name and valid trip dates are required';end if;
 insert into public.trips(workspace_id,name,purpose,destination,start_date,end_date,status,allowance_inputs)
 values(p_workspace_id,trim(p_name),nullif(trim(p_purpose),''),nullif(trim(p_destination),''),p_start_date,p_end_date,'draft',coalesce(p_inputs,'{}')) returning id into trip_id;
 if coalesce((p_inputs->>'eligible_business_trip')::boolean,false) then
  perform public.save_trip_allowances(trip_id,p_inputs,true,p_account_id,p_vat_code_id);
 end if;
 select to_jsonb(t) into result from public.trips t where t.id=trip_id;
 return result;
end $$;
revoke all on function public.create_trip_with_allowances(uuid,text,text,text,date,date,jsonb,uuid,uuid) from public,anon;
grant execute on function public.create_trip_with_allowances(uuid,text,text,text,date,date,jsonb,uuid,uuid) to authenticated;

create or replace function public.guard_trip_allowance_lodging()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.expense_category='accommodation' and new.allowance_kind is null and exists(
  select 1 from public.trip_expenses where trip_id=new.trip_id and allowance_kind='nightly' and gross_amount>0
 ) then raise exception 'Remove the overnight flat allowance before adding hotel receipts';end if;
 if new.expense_category in('meals','incidentals') and new.allowance_kind is null and new.currency is not null and exists(select 1 from public.trip_expenses e join public.trips t on t.id=e.trip_id where e.trip_id=new.trip_id and e.allowance_kind='daily' and t.allowance_snapshot->>'currency'='AED') then raise exception 'FZCO per diem already covers meals and incidentals; avoid separate claims';end if;
 if not exists(select 1 from public.trips where id=new.trip_id and workspace_id=new.workspace_id) then raise exception 'Trip expense belongs to another company';end if;
 return new;
end $$;
drop trigger if exists trip_allowance_lodging_guard on public.trip_expenses;
create trigger trip_allowance_lodging_guard before insert or update of expense_category,trip_id,workspace_id on public.trip_expenses for each row execute function public.guard_trip_allowance_lodging();
revoke all on function public.calculate_trip_allowances(text,date,date,jsonb,jsonb),public.save_trip_allowances(uuid,jsonb,boolean,uuid,uuid) from public,anon;
grant execute on function public.calculate_trip_allowances(text,date,date,jsonb,jsonb),public.save_trip_allowances(uuid,jsonb,boolean,uuid,uuid) to authenticated;
revoke all on function public.refresh_trip_allowance_snapshot(),public.guard_trip_allowance_lodging() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;

select count(*) as verified_austrian_rates from public.austrian_travel_rates;
select w.legal_name,p.daily_uae_gcc,p.daily_international,p.effective_from,p.approved_on
from public.trip_travel_policies p join public.workspaces w on w.id=p.workspace_id;
select to_regprocedure('public.create_trip_with_allowances(uuid,text,text,text,date,date,jsonb,uuid,uuid)') as create_trip_action;
