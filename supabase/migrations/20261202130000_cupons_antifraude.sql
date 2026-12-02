-- Cupons antifraude:
-- 1) "1 vez por cliente" passa a valer por CPF e e-mail (normalizado), não só pela conta:
--    criar outra conta não libera o cupom de novo.
-- 2) Nova regra "só na primeira compra": qualquer pedido anterior (não cancelado) do mesmo
--    CPF, e-mail ou conta bloqueia. Pedido pendente de OUTRA conta conta (mesmo CPF/e-mail);
--    o pedido pendente da própria conta (pagamento abandonado) não bloqueia a nova tentativa.
-- 3) Pedido com cupom exige CPF válido (dígitos verificadores), para não inventar CPF a cada compra.
-- Um pedido continua aceitando um único cupom (place_order recebe um só código).

ALTER TABLE public.coupons ADD COLUMN IF NOT EXISTS first_order_only boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS orders_shipping_document_idx ON public.orders (shipping_document);

CREATE OR REPLACE FUNCTION public.cpf_valid(_cpf text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE d int[]; s int; r int; i int;
BEGIN
  IF _cpf IS NULL OR _cpf !~ '^\d{11}$' OR _cpf ~ '^(\d)\1{10}$' THEN RETURN false; END IF;
  d := string_to_array(_cpf, NULL)::int[];
  s := 0; FOR i IN 1..9 LOOP s := s + d[i] * (11 - i); END LOOP;
  r := (s * 10) % 11; IF r = 10 THEN r := 0; END IF;
  IF r <> d[10] THEN RETURN false; END IF;
  s := 0; FOR i IN 1..10 LOOP s := s + d[i] * (12 - i); END LOOP;
  r := (s * 10) % 11; IF r = 10 THEN r := 0; END IF;
  RETURN r = d[11];
END $$;

-- Mesmo e-mail escrito de outro jeito (maiúsculas, +apelido, pontos no Gmail) = mesma pessoa
CREATE OR REPLACE FUNCTION public.email_key(_email text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN d IN ('gmail.com', 'googlemail.com') THEN replace(l, '.', '') || '@gmail.com' ELSE l || '@' || d END
  FROM (SELECT split_part(split_part(lower(btrim(coalesce(_email, ''))), '@', 1), '+', 1) AS l,
               split_part(lower(btrim(coalesce(_email, ''))), '@', 2) AS d) x
$$;

-- Prévia do checkout: confere "primeira compra" pela conta (CPF ainda não foi digitado)
CREATE OR REPLACE FUNCTION public.coupon_discount(_code text, _subtotal int, _shipping int, _uid uuid)
RETURNS TABLE (code text, kind text, products_discount int, free_shipping boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.coupons%ROWTYPE; _used int;
BEGIN
  SELECT * INTO c FROM public.coupons WHERE coupons.code = upper(btrim(_code));
  IF NOT FOUND OR NOT c.active THEN RAISE EXCEPTION 'Cupom inválido'; END IF;
  IF c.starts_at IS NOT NULL AND now() < c.starts_at THEN RAISE EXCEPTION 'Cupom ainda não está valendo'; END IF;
  IF c.ends_at IS NOT NULL AND now() > c.ends_at THEN RAISE EXCEPTION 'Cupom expirado'; END IF;
  IF _subtotal < c.min_subtotal_cents THEN
    RAISE EXCEPTION 'Cupom válido para compras a partir de R$ %', replace(to_char(c.min_subtotal_cents / 100.0, 'FM999999990.00'), '.', ',');
  END IF;
  IF c.max_uses IS NOT NULL THEN
    SELECT count(*) INTO _used FROM public.orders o WHERE o.coupon_code = c.code AND o.status <> 'cancelled';
    IF _used >= c.max_uses THEN RAISE EXCEPTION 'Cupom esgotado'; END IF;
  END IF;
  IF c.once_per_customer AND _uid IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.orders o WHERE o.coupon_code = c.code AND o.user_id = _uid AND o.status NOT IN ('cancelled', 'pending_payment')
  ) THEN RAISE EXCEPTION 'Você já usou este cupom'; END IF;
  IF c.first_order_only AND _uid IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.orders o WHERE o.user_id = _uid AND o.status NOT IN ('cancelled', 'pending_payment')
  ) THEN RAISE EXCEPTION 'Cupom válido só na primeira compra'; END IF;

  code := c.code; kind := c.kind; free_shipping := c.kind = 'free_shipping';
  products_discount := CASE c.kind
    WHEN 'percent' THEN floor(_subtotal * c.value / 100.0)::int
    WHEN 'fixed' THEN least(c.value, _subtotal)
    ELSE 0 END;
  -- Pedido nunca sai de graça (o gateway exige valor)
  IF _subtotal - products_discount + (CASE WHEN free_shipping THEN 0 ELSE _shipping END) < 100 THEN
    products_discount := greatest(0, _subtotal + CASE WHEN free_shipping THEN 0 ELSE _shipping END - 100);
  END IF;
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION public.coupon_discount(text, int, int, uuid) FROM PUBLIC, anon, authenticated;

-- Conferência final, na gravação do pedido (vale para qualquer caminho que crie pedido com cupom).
-- place_order trava a linha do cupom (FOR UPDATE), então dois pedidos simultâneos não passam juntos.
CREATE OR REPLACE FUNCTION public.orders_coupon_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.coupons%ROWTYPE; _key text := public.email_key(NEW.email);
BEGIN
  IF NEW.coupon_code IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO c FROM public.coupons WHERE code = NEW.coupon_code;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cupom inválido'; END IF;
  IF NOT public.cpf_valid(NEW.shipping_document) THEN RAISE EXCEPTION 'Para usar cupom, informe um CPF válido'; END IF;

  IF c.once_per_customer AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.coupon_code = c.code AND o.status <> 'cancelled' AND o.id <> NEW.id
      AND NOT (o.status = 'pending_payment' AND o.user_id = NEW.user_id) -- pagamento abandonado da própria conta
      AND (o.user_id = NEW.user_id OR o.shipping_document = NEW.shipping_document OR public.email_key(o.email) = _key)
  ) THEN RAISE EXCEPTION 'Este cupom já foi usado por este cliente (mesmo CPF, e-mail ou conta)'; END IF;

  IF c.first_order_only AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.status <> 'cancelled' AND o.id <> NEW.id
      AND NOT (o.status = 'pending_payment' AND o.user_id = NEW.user_id) -- pagamento abandonado da própria conta
      AND (o.user_id = NEW.user_id OR o.shipping_document = NEW.shipping_document OR public.email_key(o.email) = _key)
  ) THEN RAISE EXCEPTION 'Cupom válido só na primeira compra'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.orders_coupon_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS orders_coupon_guard ON public.orders;
CREATE TRIGGER orders_coupon_guard BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.orders_coupon_guard();

-- Conferência: deve mostrar true e true
SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'coupons' AND column_name = 'first_order_only') AS coluna_ok,
       public.cpf_valid('52998224725') AS cpf_ok;
