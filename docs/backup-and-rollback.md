# Backup And Rollback

## What Was Created Before Optimization

- Backup timestamp: `20260210_153112`
- Backup directory: `/home/ubuntu/backups/vendroom_test_20260210_153112`
- Local git tag: `backup_pre_overview_opt_20260210_153112`

Contents of the backup directory:

- `vendroom_test.bundle` - full git refs/history bundle
- `vendroom_test_files.tgz` - project files archive (without `.git` and `node_modules`)
- `vendroom_db.custom.dump` - PostgreSQL backup (`pg_dump -Fc`)
- `vendroom_db.schema.sql` - PostgreSQL schema-only dump
- `MANIFEST.txt` - metadata

## Create New Backup Snapshot

```bash
cd /home/ubuntu/vendroom_test
./scripts/backup_snapshot.sh
```

Optional custom output root:

```bash
./scripts/backup_snapshot.sh /home/ubuntu/backups
```

## Roll Back Database

```bash
cd /home/ubuntu/vendroom_test
./scripts/restore_db_from_backup.sh /home/ubuntu/backups/vendroom_test_20260210_153112/vendroom_db.custom.dump
```

After DB restore, restart app:

```bash
pm2 restart vendroom-test-app
```

## Roll Back Project Code

Use git rollback to the backup tag:

```bash
cd /home/ubuntu/vendroom_test
git checkout backup_pre_overview_opt_20260210_153112
```

Or restore project files from archive:

```bash
cd /home/ubuntu
tar -xzf /home/ubuntu/backups/vendroom_test_20260210_153112/vendroom_test_files.tgz
```

Then restart app:

```bash
pm2 restart vendroom-test-app
```

## Oracle Cloud Full-Server Image (Recommended External Safety Layer)

For full instance recovery on Oracle Cloud, use **Custom Image** or **Boot Volume Backup** in OCI console:

1. `Compute` -> `Instances` -> select instance.
2. `More actions` -> `Create custom image` (full OS image backup).
3. Also open attached boot volume -> `Create backup`.
4. Keep at least one daily and one weekly backup.

If needed, you can launch a new instance from that custom image and restore service quickly.
