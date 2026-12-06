-- Client logo, stored on project_details (every period row of a client carries it) and served by
-- GET /api/v1/periods/:periodId/logo. Sample SVG logos are seeded for the existing clients.

ALTER TABLE project_details
    ADD COLUMN IF NOT EXISTS logo      bytea,
    ADD COLUMN IF NOT EXISTS logo_mime text;

ALTER TABLE project_details
    -- image and type go together
    ADD CONSTRAINT project_details_logo_pair CHECK ((logo IS NULL) = (logo_mime IS NULL)),
    ADD CONSTRAINT project_details_logo_mime_check
        CHECK (logo_mime IS NULL OR logo_mime IN ('image/png', 'image/jpeg', 'image/webp', 'image/svg+xml')),
    ADD CONSTRAINT project_details_logo_size CHECK (logo IS NULL OR octet_length(logo) <= 524288);   -- 512 KB

-- ClientCo Industries Group: blue tile, interlocking "CC" mark
UPDATE project_details SET logo_mime = 'image/svg+xml', logo = convert_to($svg$<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3B82F6"/><stop offset="1" stop-color="#1E3A8A"/></linearGradient></defs><rect width="120" height="120" rx="24" fill="url(#g)"/><path d="M58 38a24 24 0 1 0 0 44" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round"/><path d="M80 44a18 18 0 1 0 0 32" fill="none" stroke="#93C5FD" stroke-width="7" stroke-linecap="round"/><text x="60" y="108" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="11" font-weight="700" letter-spacing="2" fill="#DBEAFE">CLIENTCO</text></svg>$svg$, 'UTF8')
 WHERE tenant_id = '00000000-0000-0000-0000-0000000000c1';

-- Meridian Capital Partners: dark teal tile, meridian arc through an "M"
UPDATE project_details SET logo_mime = 'image/svg+xml', logo = convert_to($svg$<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0F766E"/><stop offset="1" stop-color="#134E4A"/></linearGradient></defs><rect width="120" height="120" rx="24" fill="url(#g)"/><circle cx="60" cy="54" r="30" fill="none" stroke="#5EEAD4" stroke-width="3" opacity=".7"/><path d="M60 24v60" stroke="#5EEAD4" stroke-width="3" opacity=".7"/><path d="M36 74V38l24 26 24-26v36" fill="none" stroke="#fff" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"/><text x="60" y="108" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="11" font-weight="700" letter-spacing="2" fill="#CCFBF1">MERIDIAN</text></svg>$svg$, 'UTF8')
 WHERE tenant_id = '00000000-0000-0000-0000-0000000000c2';

-- Halcyon Foods Holding: warm tile, sun over a leaf
UPDATE project_details SET logo_mime = 'image/svg+xml', logo = convert_to($svg$<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F59E0B"/><stop offset="1" stop-color="#C2410C"/></linearGradient></defs><rect width="120" height="120" rx="24" fill="url(#g)"/><circle cx="60" cy="46" r="17" fill="#FEF3C7"/><path d="M30 80c14-24 46-28 60-14-16 2-30 8-40 20-6 0-14-2-20-6z" fill="#16A34A"/><path d="M38 80c12-8 28-12 44-12" fill="none" stroke="#BBF7D0" stroke-width="2.5" stroke-linecap="round"/><text x="60" y="108" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="11" font-weight="700" letter-spacing="2" fill="#FFF7ED">HALCYON</text></svg>$svg$, 'UTF8')
 WHERE tenant_id = '00000000-0000-0000-0000-0000000000c3';
