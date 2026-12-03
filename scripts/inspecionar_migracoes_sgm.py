"""Inspeciona metadados do SGM pelo Session Pooler em transação somente leitura."""
import argparse
from getpass import GetPassWarning, getpass
import json
import os
from pathlib import Path
import warnings

from importar_sgm_v553 import parametros_postgres


QUERIES = {
    'servidor': """
        select version(), current_database(), session_user, current_user,
               current_setting('transaction_read_only')
    """,
    'pre_requisitos': """
        select to_regclass('auth.users') as auth_users, to_regprocedure('auth.uid()') as auth_uid,
               to_regprocedure('auth.jwt()') as auth_jwt,
               to_regprocedure('pg_catalog.gen_random_uuid()') as gen_random_uuid,
               to_regrole('anon') as anon, to_regrole('authenticated') as authenticated,
               has_schema_privilege('public', 'CREATE') as public_create,
               has_column_privilege(to_regclass('auth.users'), 'id', 'REFERENCES') as auth_users_references
    """,
    'objetos': """
        select n.nspname, c.relname, c.relkind, pg_get_userbyid(c.relowner),
               pg_has_role(c.relowner, 'USAGE'), c.relrowsecurity, c.relforcerowsecurity, c.relacl
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where left(c.relname, 4) = 'sgm_' order by 1, 2
    """,
    'colunas': """
        select c.relname, a.attname, format_type(a.atttypid, a.atttypmod),
               a.attnotnull, a.attacl,
               has_column_privilege(to_regrole('anon'), c.oid, a.attnum, 'SELECT') as anon_select,
               has_column_privilege(to_regrole('authenticated'), c.oid, a.attnum, 'SELECT')
                   as authenticated_select,
               has_column_privilege(to_regrole('authenticated'), c.oid, a.attnum, 'INSERT,UPDATE')
                   as authenticated_write
        from pg_attribute a join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname in ('sgm_profiles', 'sgm_campaigns', 'sgm_orders')
          and a.attnum > 0 and not a.attisdropped order by c.relname, a.attnum
    """,
    'constraints': """
        select c.relname, t.conname, pg_get_constraintdef(t.oid)
        from pg_constraint t join pg_class c on c.oid = t.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and left(c.relname, 4) = 'sgm_' order by 1, 2
    """,
    'politicas': """
        select tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies
        where schemaname = 'public' and left(tablename, 4) = 'sgm_' order by 1, 2
    """,
    'privilegios_padrao': """
        select pg_get_userbyid(d.defaclrole) as owner, coalesce(n.nspname, '(global)') as schema, d.defaclacl
        from pg_default_acl d left join pg_namespace n on n.oid = d.defaclnamespace
        where d.defaclobjtype = 'r' and (d.defaclnamespace = 0 or n.nspname = 'public')
        order by 1, 2
    """,
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--confirmar-ref', required=True)
    parser.add_argument('--testar-tls', action='store_true',
                        help='Testar TLS com senha vazia, sem consultar o banco')
    args = parser.parse_args()
    etapa = 'conexão autenticada'
    try:
        params = parametros_postgres(args.confirmar_ref, session_pooler=True)
        import psycopg
        from psycopg.rows import dict_row

        if args.testar_tls:
            from psycopg import pq
            from psycopg.conninfo import make_conninfo

            # An empty password could trigger .pgpass. Use a nonexistent passfile instead.
            conninfo = make_conninfo(**params, password='', passfile=os.devnull)
            conn = pq.PGconn.connect(conninfo.encode())
            try:
                if conn.needs_password or b'fe_sendauth: no password supplied' in conn.error_message:
                    print('TLS verify-full validado pelo libpq até a autenticação.')
                    return 0
                print('O teste TLS não chegou a uma solicitação de senha.')
                return 1
            finally:
                conn.finish()

        with warnings.catch_warnings():
            warnings.simplefilter('error', GetPassWarning)
            password = os.environ.get('SGM_SUPABASE_DB_PASSWORD') or getpass('Senha PostgreSQL do SGM: ')
        if not password:
            raise ValueError('Senha PostgreSQL ausente')
        with psycopg.connect(**params, password=password, row_factory=dict_row) as connection:
            etapa = 'consulta de metadados'
            connection.read_only = True
            with connection.cursor() as cursor:
                cursor.execute("set local statement_timeout = '15s'")
                report = {}
                for label, query in QUERIES.items():
                    cursor.execute(query)
                    report[label] = cursor.fetchall()
                cursor.execute("select to_regclass('supabase_migrations.schema_migrations') as historico")
                historical_table = cursor.fetchone()['historico']
                remote = None
                if historical_table:
                    cursor.execute('select version from supabase_migrations.schema_migrations order by version')
                    remote = [row['version'] for row in cursor.fetchall()]
                directory = Path(__file__).resolve().parents[1] / 'supabase' / 'migrations'
                local = {p.name.split('_', 1)[0]: p.name for p in sorted(directory.glob('*.sql'))}
                report['migracoes'] = {
                    'historico_remoto': remote,
                    'locais': list(local.values()),
                    'somente_locais': [local[v] for v in sorted(local.keys() - set(remote or []))],
                    'somente_remotas': sorted(set(remote or []) - local.keys()),
                }
                print('Autenticação PostgreSQL e TLS verify-full confirmados.')
                print(json.dumps(report, ensure_ascii=False, indent=2, default=str))
    except (ValueError, ImportError) as error:
        print(error)
        return 1
    except (GetPassWarning, EOFError, KeyboardInterrupt):
        print('Use um terminal local interativo para informar a senha sem eco.')
        return 1
    except psycopg.Error as error:
        print(f'Falha na etapa: {etapa} ({type(error).__name__}, SQLSTATE {error.sqlstate or "indisponível"}).')
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
