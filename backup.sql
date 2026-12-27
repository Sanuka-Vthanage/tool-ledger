--
-- PostgreSQL database dump
--

\restrict zKXa48BdVuLgiw5dqPxfPUEjhSWaTCXrLvNNzYPXehDg5OTHX9LVcF2Ek45aGzK

-- Dumped from database version 16.16 (Debian 16.16-1.pgdg13+1)
-- Dumped by pg_dump version 16.16 (Debian 16.16-1.pgdg13+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: alembic_version; Type: TABLE; Schema: public; Owner: toolledger
--

CREATE TABLE public.alembic_version (
    version_num character varying(32) NOT NULL
);


ALTER TABLE public.alembic_version OWNER TO toolledger;

--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: toolledger
--

CREATE TABLE public.audit_logs (
    id integer NOT NULL,
    action character varying(60) NOT NULL,
    entity_type character varying(40) NOT NULL,
    entity_id integer,
    reason text NOT NULL,
    details text,
    created_by_id integer NOT NULL,
    created_at timestamp with time zone NOT NULL
);


ALTER TABLE public.audit_logs OWNER TO toolledger;

--
-- Name: audit_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: toolledger
--

CREATE SEQUENCE public.audit_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.audit_logs_id_seq OWNER TO toolledger;

--
-- Name: audit_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: toolledger
--

ALTER SEQUENCE public.audit_logs_id_seq OWNED BY public.audit_logs.id;


--
-- Name: customers; Type: TABLE; Schema: public; Owner: toolledger
--

CREATE TABLE public.customers (
    id integer NOT NULL,
    name character varying(120) NOT NULL,
    phone character varying(40),
    id_number character varying(60),
    notes text,
    created_at timestamp with time zone NOT NULL
);


ALTER TABLE public.customers OWNER TO toolledger;

--
-- Name: customers_id_seq; Type: SEQUENCE; Schema: public; Owner: toolledger
--

CREATE SEQUENCE public.customers_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.customers_id_seq OWNER TO toolledger;

--
-- Name: customers_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: toolledger
--

ALTER SEQUENCE public.customers_id_seq OWNED BY public.customers.id;


--
-- Name: items; Type: TABLE; Schema: public; Owner: toolledger
--

CREATE TABLE public.items (
    id integer NOT NULL,
    sku character varying(60) NOT NULL,
    name character varying(160) NOT NULL,
    description text,
    sale_price numeric(12,2) NOT NULL,
    rent_daily_rate numeric(12,2) NOT NULL,
    rent_weekly_rate numeric(12,2),
    rent_monthly_rate numeric(12,2),
    deposit_amount numeric(12,2) NOT NULL,
    stock_on_hand integer NOT NULL,
    can_sell boolean NOT NULL,
    can_rent boolean NOT NULL,
    active boolean NOT NULL,
    created_at timestamp with time zone NOT NULL
);


ALTER TABLE public.items OWNER TO toolledger;

--
-- Name: items_id_seq; Type: SEQUENCE; Schema: public; Owner: toolledger
--

CREATE SEQUENCE public.items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.items_id_seq OWNER TO toolledger;

--
-- Name: items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: toolledger
--

ALTER SEQUENCE public.items_id_seq OWNED BY public.items.id;


--
-- Name: payments; Type: TABLE; Schema: public; Owner: toolledger
--

CREATE TABLE public.payments (
    id integer NOT NULL,
    rental_id integer,
    sale_id integer,
    amount numeric(12,2) NOT NULL,
    method character varying(30) NOT NULL,
    paid_at timestamp with time zone NOT NULL,
    note text,
    created_by_id integer NOT NULL,
    voided boolean NOT NULL,
    void_reason text,
    created_at timestamp with time zone NOT NULL
);


ALTER TABLE public.payments OWNER TO toolledger;

--
-- Name: payments_id_seq; Type: SEQUENCE; Schema: public; Owner: toolledger
--

CREATE SEQUENCE public.payments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.payments_id_seq OWNER TO toolledger;

--
-- Name: payments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: toolledger
--

ALTER SEQUENCE public.payments_id_seq OWNED BY public.payments.id;


--
-- Name: rental_items; Type: TABLE; Schema: public; Owner: toolledger
--

CREATE TABLE public.rental_items (
    id integer NOT NULL,
    rental_id integer NOT NULL,
    item_id integer NOT NULL,
    quantity integer NOT NULL,
    daily_rate_snapshot numeric(12,2) NOT NULL,
    weekly_rate_snapshot numeric(12,2),
    monthly_rate_snapshot numeric(12,2),
    deposit_snapshot numeric(12,2) NOT NULL,
    line_subtotal numeric(12,2) NOT NULL
);


ALTER TABLE public.rental_items OWNER TO toolledger;

--
-- Name: rental_items_id_seq; Type: SEQUENCE; Schema: public; Owner: toolledger
--

CREATE SEQUENCE public.rental_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.rental_items_id_seq OWNER TO toolledger;

--
-- Name: rental_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: toolledger
--

ALTER SEQUENCE public.rental_items_id_seq OWNED BY public.rental_items.id;


--
-- Name: rental_return_lines; Type: TABLE; Schema: public; Owner: toolledger
--

CREATE TABLE public.rental_return_lines (
    id integer NOT NULL,
    return_id integer NOT NULL,
    rental_item_id integer NOT NULL,
    qty integer NOT NULL,
    condition character varying(20) NOT NULL,
    days_charged integer NOT NULL,
    charge numeric(12,2) NOT NULL,
    damage_charge numeric(12,2) NOT NULL
);


ALTER TABLE public.rental_return_lines OWNER TO toolledger;

--
-- Name: rental_return_lines_id_seq; Type: SEQUENCE; Schema: public; Owner: toolledger
--

CREATE SEQUENCE public.rental_return_lines_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.rental_return_lines_id_seq OWNER TO toolledger;

--
-- Name: rental_return_lines_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: toolledger
--

ALTER SEQUENCE public.rental_return_lines_id_seq OWNED BY public.rental_return_lines.id;


--
-- Name: rental_returns; Type: TABLE; Schema: public; Owner: toolledger
--

CREATE TABLE public.rental_returns (
    id integer NOT NULL,
    rental_id integer NOT NULL,
    returned_at timestamp with time zone NOT NULL,
    note text,
    created_by_id integer NOT NULL,
    voided boolean NOT NULL,
    void_reason text,
    created_at timestamp with time zone NOT NULL
);


ALTER TABLE public.rental_returns OWNER TO toolledger;

--
-- Name: rental_returns_id_seq; Type: SEQUENCE; Schema: public; Owner: toolledger
--

CREATE SEQUENCE public.rental_returns_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.rental_returns_id_seq OWNER TO toolledger;

--
-- Name: rental_returns_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: toolledger
--

ALTER SEQUENCE public.rental_returns_id_seq OWNED BY public.rental_returns.id;


--
-- Name: rentals; Type: TABLE; Schema: public; Owner: toolledger
--

CREATE TABLE public.rentals (
    id integer NOT NULL,
    customer_id integer NOT NULL,
    department character varying(20) NOT NULL,
    status character varying(20) NOT NULL,
    rented_out_at timestamp with time zone NOT NULL,
    due_at timestamp with time zone,
    returned_at timestamp with time zone,
    paid_at timestamp with time zone,
    deposit_total numeric(12,2) NOT NULL,
    rental_subtotal numeric(12,2) NOT NULL,
    late_fee numeric(12,2) NOT NULL,
    damage_fee numeric(12,2) NOT NULL,
    total numeric(12,2) NOT NULL,
    amount_paid numeric(12,2) NOT NULL,
    payment_method character varying(30),
    note character varying(255),
    created_by_id integer NOT NULL,
    created_at timestamp with time zone NOT NULL
);


ALTER TABLE public.rentals OWNER TO toolledger;

--
-- Name: rentals_id_seq; Type: SEQUENCE; Schema: public; Owner: toolledger
--

CREATE SEQUENCE public.rentals_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.rentals_id_seq OWNER TO toolledger;

--
-- Name: rentals_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: toolledger
--

ALTER SEQUENCE public.rentals_id_seq OWNED BY public.rentals.id;


--
-- Name: sale_items; Type: TABLE; Schema: public; Owner: toolledger
--

CREATE TABLE public.sale_items (
    id integer NOT NULL,
    sale_id integer NOT NULL,
    item_id integer NOT NULL,
    quantity integer NOT NULL,
    unit_price numeric(12,2) NOT NULL,
    line_total numeric(12,2) NOT NULL
);


ALTER TABLE public.sale_items OWNER TO toolledger;

--
-- Name: sale_items_id_seq; Type: SEQUENCE; Schema: public; Owner: toolledger
--

CREATE SEQUENCE public.sale_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.sale_items_id_seq OWNER TO toolledger;

--
-- Name: sale_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: toolledger
--

ALTER SEQUENCE public.sale_items_id_seq OWNED BY public.sale_items.id;


--
-- Name: sales; Type: TABLE; Schema: public; Owner: toolledger
--

CREATE TABLE public.sales (
    id integer NOT NULL,
    customer_id integer,
    department character varying(20) NOT NULL,
    status character varying(20) NOT NULL,
    subtotal numeric(12,2) NOT NULL,
    discount numeric(12,2) NOT NULL,
    total numeric(12,2) NOT NULL,
    payment_method character varying(30) NOT NULL,
    paid_at timestamp with time zone,
    created_by_id integer NOT NULL,
    created_at timestamp with time zone NOT NULL,
    note character varying(255)
);


ALTER TABLE public.sales OWNER TO toolledger;

--
-- Name: sales_id_seq; Type: SEQUENCE; Schema: public; Owner: toolledger
--

CREATE SEQUENCE public.sales_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.sales_id_seq OWNER TO toolledger;

--
-- Name: sales_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: toolledger
--

ALTER SEQUENCE public.sales_id_seq OWNED BY public.sales.id;


--
-- Name: stock_movements; Type: TABLE; Schema: public; Owner: toolledger
--

CREATE TABLE public.stock_movements (
    id integer NOT NULL,
    item_id integer NOT NULL,
    quantity_delta integer NOT NULL,
    reason character varying(40) NOT NULL,
    department character varying(20) NOT NULL,
    ref_type character varying(40),
    ref_id integer,
    note character varying(255),
    created_by_id integer NOT NULL,
    created_at timestamp with time zone NOT NULL
);


ALTER TABLE public.stock_movements OWNER TO toolledger;

--
-- Name: stock_movements_id_seq; Type: SEQUENCE; Schema: public; Owner: toolledger
--

CREATE SEQUENCE public.stock_movements_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.stock_movements_id_seq OWNER TO toolledger;

--
-- Name: stock_movements_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: toolledger
--

ALTER SEQUENCE public.stock_movements_id_seq OWNED BY public.stock_movements.id;


--
-- Name: users; Type: TABLE; Schema: public; Owner: toolledger
--

CREATE TABLE public.users (
    id integer NOT NULL,
    username character varying(80) NOT NULL,
    full_name character varying(120) NOT NULL,
    password_hash character varying(256) NOT NULL,
    role character varying(32) NOT NULL,
    active boolean NOT NULL,
    created_at timestamp with time zone NOT NULL
);


ALTER TABLE public.users OWNER TO toolledger;

--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: toolledger
--

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.users_id_seq OWNER TO toolledger;

--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: toolledger
--

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


--
-- Name: audit_logs id; Type: DEFAULT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.audit_logs ALTER COLUMN id SET DEFAULT nextval('public.audit_logs_id_seq'::regclass);


--
-- Name: customers id; Type: DEFAULT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.customers ALTER COLUMN id SET DEFAULT nextval('public.customers_id_seq'::regclass);


--
-- Name: items id; Type: DEFAULT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.items ALTER COLUMN id SET DEFAULT nextval('public.items_id_seq'::regclass);


--
-- Name: payments id; Type: DEFAULT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.payments ALTER COLUMN id SET DEFAULT nextval('public.payments_id_seq'::regclass);


--
-- Name: rental_items id; Type: DEFAULT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rental_items ALTER COLUMN id SET DEFAULT nextval('public.rental_items_id_seq'::regclass);


--
-- Name: rental_return_lines id; Type: DEFAULT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rental_return_lines ALTER COLUMN id SET DEFAULT nextval('public.rental_return_lines_id_seq'::regclass);


--
-- Name: rental_returns id; Type: DEFAULT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rental_returns ALTER COLUMN id SET DEFAULT nextval('public.rental_returns_id_seq'::regclass);


--
-- Name: rentals id; Type: DEFAULT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rentals ALTER COLUMN id SET DEFAULT nextval('public.rentals_id_seq'::regclass);


--
-- Name: sale_items id; Type: DEFAULT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.sale_items ALTER COLUMN id SET DEFAULT nextval('public.sale_items_id_seq'::regclass);


--
-- Name: sales id; Type: DEFAULT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.sales ALTER COLUMN id SET DEFAULT nextval('public.sales_id_seq'::regclass);


--
-- Name: stock_movements id; Type: DEFAULT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.stock_movements ALTER COLUMN id SET DEFAULT nextval('public.stock_movements_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


--
-- Data for Name: alembic_version; Type: TABLE DATA; Schema: public; Owner: toolledger
--

COPY public.alembic_version (version_num) FROM stdin;
711df48fe4fe
\.


--
-- Data for Name: audit_logs; Type: TABLE DATA; Schema: public; Owner: toolledger
--

COPY public.audit_logs (id, action, entity_type, entity_id, reason, details, created_by_id, created_at) FROM stdin;
1	void_payment	payment	1	123	rental=1, amount=5.00	1	2026-12-18 08:12:52.239549+00
2	void_return	rental_return	1	123	rental=1, returned_at=2026-12-17 18:34:00+00:00	1	2026-12-18 08:12:59.451743+00
\.


--
-- Data for Name: customers; Type: TABLE DATA; Schema: public; Owner: toolledger
--

COPY public.customers (id, name, phone, id_number, notes, created_at) FROM stdin;
1	abc company	123456789	12323457	\N	2026-12-17 10:03:15.947144+00
2	def company	4455667788	234344	\N	2026-12-17 10:08:49.32528+00
3	test 1	55667788	324324254	\N	2026-12-19 08:18:28.166778+00
\.


--
-- Data for Name: items; Type: TABLE DATA; Schema: public; Owner: toolledger
--

COPY public.items (id, sku, name, description, sale_price, rent_daily_rate, rent_weekly_rate, rent_monthly_rate, deposit_amount, stock_on_hand, can_sell, can_rent, active, created_at) FROM stdin;
3	PE3	Tool A	sell tool	3000.00	0.00	\N	\N	0.00	2	t	f	t	2026-12-17 10:21:35.414487+00
2	PE2	tool B	another new tool	0.00	10.00	\N	\N	0.00	65	f	t	t	2026-12-17 10:15:08.433475+00
1	PE1	tool c	new tool	0.00	5.00	\N	\N	0.00	8	f	t	t	2026-12-17 10:10:56.451095+00
\.


--
-- Data for Name: payments; Type: TABLE DATA; Schema: public; Owner: toolledger
--

COPY public.payments (id, rental_id, sale_id, amount, method, paid_at, note, created_by_id, voided, void_reason, created_at) FROM stdin;
1	1	\N	5.00	cash	2026-12-18 06:46:47.784218+00	\N	1	t	123	2026-12-18 06:46:47.786703+00
2	1	\N	10.00	cash	2026-12-18 08:14:40.193626+00	jghf	1	f	\N	2026-12-18 08:14:40.195612+00
3	1	\N	10.00	cash	2026-12-19 08:11:28.208076+00	full	1	f	\N	2026-12-19 08:11:28.210003+00
\.


--
-- Data for Name: rental_items; Type: TABLE DATA; Schema: public; Owner: toolledger
--

COPY public.rental_items (id, rental_id, item_id, quantity, daily_rate_snapshot, weekly_rate_snapshot, monthly_rate_snapshot, deposit_snapshot, line_subtotal) FROM stdin;
1	1	1	4	5.00	\N	\N	0.00	80.00
2	2	1	2	5.00	\N	\N	0.00	0.00
\.


--
-- Data for Name: rental_return_lines; Type: TABLE DATA; Schema: public; Owner: toolledger
--

COPY public.rental_return_lines (id, return_id, rental_item_id, qty, condition, days_charged, charge, damage_charge) FROM stdin;
1	1	1	1	ok	1	5.00	0.00
2	2	1	2	ok	1	10.00	0.00
3	3	1	2	ok	1	10.00	0.00
\.


--
-- Data for Name: rental_returns; Type: TABLE DATA; Schema: public; Owner: toolledger
--

COPY public.rental_returns (id, rental_id, returned_at, note, created_by_id, voided, void_reason, created_at) FROM stdin;
1	1	2026-12-17 18:34:00+00	\N	1	t	123	2026-12-17 13:04:37.869574+00
2	1	2026-12-18 13:44:00+00	new re	1	f	\N	2026-12-18 08:14:40.188982+00
3	1	2026-12-19 13:40:00+00	full return	1	f	\N	2026-12-19 08:11:28.202891+00
\.


--
-- Data for Name: rentals; Type: TABLE DATA; Schema: public; Owner: toolledger
--

COPY public.rentals (id, customer_id, department, status, rented_out_at, due_at, returned_at, paid_at, deposit_total, rental_subtotal, late_fee, damage_fee, total, amount_paid, payment_method, note, created_by_id, created_at) FROM stdin;
1	1	rental	paid	2026-12-17 15:42:00+00	2026-12-20 15:43:00+00	2026-12-19 13:40:00+00	2026-12-19 08:11:28.208076+00	0.00	20.00	0.00	0.00	20.00	20.00	cash	\N	1	2026-12-17 10:13:20.57089+00
2	3	rental	active	2026-12-19 13:46:00+00	\N	\N	\N	0.00	0.00	0.00	0.00	0.00	0.00	\N	\N	1	2026-12-19 08:19:09.41631+00
\.


--
-- Data for Name: sale_items; Type: TABLE DATA; Schema: public; Owner: toolledger
--

COPY public.sale_items (id, sale_id, item_id, quantity, unit_price, line_total) FROM stdin;
1	1	3	2	3000.00	6000.00
2	2	3	1	3000.00	3000.00
\.


--
-- Data for Name: sales; Type: TABLE DATA; Schema: public; Owner: toolledger
--

COPY public.sales (id, customer_id, department, status, subtotal, discount, total, payment_method, paid_at, created_by_id, created_at, note) FROM stdin;
1	\N	sales	completed	6000.00	30.00	5970.00	cash	2026-12-17 10:23:54.536353+00	1	2026-12-17 10:23:54.537643+00	\N
2	\N	sales	completed	3000.00	0.00	3000.00	credit	2026-12-18 07:22:20.17094+00	1	2026-12-18 07:22:20.172104+00	\N
\.


--
-- Data for Name: stock_movements; Type: TABLE DATA; Schema: public; Owner: toolledger
--

COPY public.stock_movements (id, item_id, quantity_delta, reason, department, ref_type, ref_id, note, created_by_id, created_at) FROM stdin;
1	1	10	purchase	sales	initial_stock	1	Initial stock	1	2026-12-17 10:10:56.45694+00
2	1	-4	rent_out	rental	rental	1	\N	1	2026-12-17 10:13:20.577076+00
3	2	60	purchase	sales	initial_stock	2	Initial stock	1	2026-12-17 10:15:08.43654+00
4	3	5	purchase	sales	initial_stock	3	Initial stock	1	2026-12-17 10:21:35.417217+00
5	3	-2	sale	sales	sale	1	\N	1	2026-12-17 10:23:54.542804+00
6	1	1	rent_return	rental	rental_return	1	Returned to stock	1	2026-12-17 13:04:37.878915+00
7	3	-1	sale	sales	sale	2	\N	1	2026-12-18 07:22:20.183496+00
8	1	-1	rent_return_void	rental	rental_return_void	1	Void return: 123	1	2026-12-18 08:12:59.453353+00
9	1	2	rent_return	rental	rental_return	2	Returned to stock	1	2026-12-18 08:14:40.196644+00
10	2	5	adjustment	sales	manual_adjustment	\N	\N	1	2026-12-19 08:10:12.069056+00
11	1	2	rent_return	rental	rental_return	3	Returned to stock	1	2026-12-19 08:11:28.211623+00
12	1	-2	rent_out	rental	rental	2	\N	1	2026-12-19 08:19:09.421437+00
\.


--
-- Data for Name: users; Type: TABLE DATA; Schema: public; Owner: toolledger
--

COPY public.users (id, username, full_name, password_hash, role, active, created_at) FROM stdin;
1	test 1	test 1	scrypt:32768:8:1$KtpjNsgj5ddMCoLx$3307f1fb264d3511c05b68a656c080543737568118a5dd12cc28ba22cd2bbc2b2fe5c47908b45045b6399ca478140486fbb8cd7ec6b28473d32293287a0dc62d	owner	t	2026-12-17 10:00:32.441736+00
\.


--
-- Name: audit_logs_id_seq; Type: SEQUENCE SET; Schema: public; Owner: toolledger
--

SELECT pg_catalog.setval('public.audit_logs_id_seq', 2, true);


--
-- Name: customers_id_seq; Type: SEQUENCE SET; Schema: public; Owner: toolledger
--

SELECT pg_catalog.setval('public.customers_id_seq', 3, true);


--
-- Name: items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: toolledger
--

SELECT pg_catalog.setval('public.items_id_seq', 3, true);


--
-- Name: payments_id_seq; Type: SEQUENCE SET; Schema: public; Owner: toolledger
--

SELECT pg_catalog.setval('public.payments_id_seq', 3, true);


--
-- Name: rental_items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: toolledger
--

SELECT pg_catalog.setval('public.rental_items_id_seq', 2, true);


--
-- Name: rental_return_lines_id_seq; Type: SEQUENCE SET; Schema: public; Owner: toolledger
--

SELECT pg_catalog.setval('public.rental_return_lines_id_seq', 3, true);


--
-- Name: rental_returns_id_seq; Type: SEQUENCE SET; Schema: public; Owner: toolledger
--

SELECT pg_catalog.setval('public.rental_returns_id_seq', 3, true);


--
-- Name: rentals_id_seq; Type: SEQUENCE SET; Schema: public; Owner: toolledger
--

SELECT pg_catalog.setval('public.rentals_id_seq', 2, true);


--
-- Name: sale_items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: toolledger
--

SELECT pg_catalog.setval('public.sale_items_id_seq', 2, true);


--
-- Name: sales_id_seq; Type: SEQUENCE SET; Schema: public; Owner: toolledger
--

SELECT pg_catalog.setval('public.sales_id_seq', 2, true);


--
-- Name: stock_movements_id_seq; Type: SEQUENCE SET; Schema: public; Owner: toolledger
--

SELECT pg_catalog.setval('public.stock_movements_id_seq', 12, true);


--
-- Name: users_id_seq; Type: SEQUENCE SET; Schema: public; Owner: toolledger
--

SELECT pg_catalog.setval('public.users_id_seq', 1, true);


--
-- Name: alembic_version alembic_version_pkc; Type: CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.alembic_version
    ADD CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);


--
-- Name: customers customers_pkey; Type: CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.customers
    ADD CONSTRAINT customers_pkey PRIMARY KEY (id);


--
-- Name: items items_pkey; Type: CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.items
    ADD CONSTRAINT items_pkey PRIMARY KEY (id);


--
-- Name: payments payments_pkey; Type: CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);


--
-- Name: rental_items rental_items_pkey; Type: CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rental_items
    ADD CONSTRAINT rental_items_pkey PRIMARY KEY (id);


--
-- Name: rental_return_lines rental_return_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rental_return_lines
    ADD CONSTRAINT rental_return_lines_pkey PRIMARY KEY (id);


--
-- Name: rental_returns rental_returns_pkey; Type: CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rental_returns
    ADD CONSTRAINT rental_returns_pkey PRIMARY KEY (id);


--
-- Name: rentals rentals_pkey; Type: CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rentals
    ADD CONSTRAINT rentals_pkey PRIMARY KEY (id);


--
-- Name: sale_items sale_items_pkey; Type: CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.sale_items
    ADD CONSTRAINT sale_items_pkey PRIMARY KEY (id);


--
-- Name: sales sales_pkey; Type: CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.sales
    ADD CONSTRAINT sales_pkey PRIMARY KEY (id);


--
-- Name: stock_movements stock_movements_pkey; Type: CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.stock_movements
    ADD CONSTRAINT stock_movements_pkey PRIMARY KEY (id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: ix_customers_name; Type: INDEX; Schema: public; Owner: toolledger
--

CREATE INDEX ix_customers_name ON public.customers USING btree (name);


--
-- Name: ix_items_sku; Type: INDEX; Schema: public; Owner: toolledger
--

CREATE UNIQUE INDEX ix_items_sku ON public.items USING btree (sku);


--
-- Name: ix_payments_rental_id; Type: INDEX; Schema: public; Owner: toolledger
--

CREATE INDEX ix_payments_rental_id ON public.payments USING btree (rental_id);


--
-- Name: ix_payments_sale_id; Type: INDEX; Schema: public; Owner: toolledger
--

CREATE INDEX ix_payments_sale_id ON public.payments USING btree (sale_id);


--
-- Name: ix_rental_items_rental_id; Type: INDEX; Schema: public; Owner: toolledger
--

CREATE INDEX ix_rental_items_rental_id ON public.rental_items USING btree (rental_id);


--
-- Name: ix_rental_return_lines_rental_item_id; Type: INDEX; Schema: public; Owner: toolledger
--

CREATE INDEX ix_rental_return_lines_rental_item_id ON public.rental_return_lines USING btree (rental_item_id);


--
-- Name: ix_rental_return_lines_return_id; Type: INDEX; Schema: public; Owner: toolledger
--

CREATE INDEX ix_rental_return_lines_return_id ON public.rental_return_lines USING btree (return_id);


--
-- Name: ix_rental_returns_rental_id; Type: INDEX; Schema: public; Owner: toolledger
--

CREATE INDEX ix_rental_returns_rental_id ON public.rental_returns USING btree (rental_id);


--
-- Name: ix_sale_items_sale_id; Type: INDEX; Schema: public; Owner: toolledger
--

CREATE INDEX ix_sale_items_sale_id ON public.sale_items USING btree (sale_id);


--
-- Name: ix_stock_movements_item_id; Type: INDEX; Schema: public; Owner: toolledger
--

CREATE INDEX ix_stock_movements_item_id ON public.stock_movements USING btree (item_id);


--
-- Name: ix_users_username; Type: INDEX; Schema: public; Owner: toolledger
--

CREATE UNIQUE INDEX ix_users_username ON public.users USING btree (username);


--
-- Name: audit_logs audit_logs_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id);


--
-- Name: payments payments_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id);


--
-- Name: payments payments_rental_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_rental_id_fkey FOREIGN KEY (rental_id) REFERENCES public.rentals(id);


--
-- Name: payments payments_sale_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES public.sales(id);


--
-- Name: rental_items rental_items_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rental_items
    ADD CONSTRAINT rental_items_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.items(id);


--
-- Name: rental_items rental_items_rental_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rental_items
    ADD CONSTRAINT rental_items_rental_id_fkey FOREIGN KEY (rental_id) REFERENCES public.rentals(id);


--
-- Name: rental_return_lines rental_return_lines_rental_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rental_return_lines
    ADD CONSTRAINT rental_return_lines_rental_item_id_fkey FOREIGN KEY (rental_item_id) REFERENCES public.rental_items(id);


--
-- Name: rental_return_lines rental_return_lines_return_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rental_return_lines
    ADD CONSTRAINT rental_return_lines_return_id_fkey FOREIGN KEY (return_id) REFERENCES public.rental_returns(id);


--
-- Name: rental_returns rental_returns_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rental_returns
    ADD CONSTRAINT rental_returns_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id);


--
-- Name: rental_returns rental_returns_rental_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rental_returns
    ADD CONSTRAINT rental_returns_rental_id_fkey FOREIGN KEY (rental_id) REFERENCES public.rentals(id);


--
-- Name: rentals rentals_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rentals
    ADD CONSTRAINT rentals_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id);


--
-- Name: rentals rentals_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.rentals
    ADD CONSTRAINT rentals_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers(id);


--
-- Name: sale_items sale_items_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.sale_items
    ADD CONSTRAINT sale_items_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.items(id);


--
-- Name: sale_items sale_items_sale_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.sale_items
    ADD CONSTRAINT sale_items_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES public.sales(id);


--
-- Name: sales sales_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.sales
    ADD CONSTRAINT sales_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id);


--
-- Name: sales sales_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.sales
    ADD CONSTRAINT sales_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers(id);


--
-- Name: stock_movements stock_movements_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.stock_movements
    ADD CONSTRAINT stock_movements_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id);


--
-- Name: stock_movements stock_movements_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: toolledger
--

ALTER TABLE ONLY public.stock_movements
    ADD CONSTRAINT stock_movements_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.items(id);


--
-- PostgreSQL database dump complete
--

\unrestrict zKXa48BdVuLgiw5dqPxfPUEjhSWaTCXrLvNNzYPXehDg5OTHX9LVcF2Ek45aGzK

