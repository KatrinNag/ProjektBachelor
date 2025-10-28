<?php

require __DIR__ . '/db.php';

// ===== Passwort prüfen =====
const ADMIN_PWD_HASH = '$2y$10$UO8GtY9it3PVYm4b1sRGEerGn/A9ybuMmyd.uEhleTteNfRUq0PJa';
//klinikadmin

header('Content-Type: text/plain; charset=utf-8'); 
$raw = file_get_contents('php://input');
$in  = json_decode($raw ?? '', true);
$pwd = $in['password'] ?? '';

if (!password_verify($pwd, ADMIN_PWD_HASH)) {
  http_response_code(401);
  header('Content-Type: application/json; charset=utf-8');
  echo json_encode(['ok'=>false,'error'=>'UNAUTHORIZED']);
  exit;
}

// ===== CSV-Header =====
$filename = "zugriffe_last30_" . date('Ymd_His') . ".csv";
header('Content-Type: text/csv; charset=utf-8');
header("Content-Disposition: attachment; filename=\"$filename\"");

// Ausgabe-Stream + UTF-8 BOM (für Excel)
$out = fopen('php://output', 'w');
fwrite($out, "\xEF\xBB\xBF");
$sep = ';';

// letzte 30 Tage (Rohdaten)
$sql = "SELECT id, created_at, start_name, dest_name, route_nodes, user_agent, referrer
        FROM zugriffe
        WHERE created_at >= (NOW() - INTERVAL 30 DAY)
        ORDER BY id DESC";

try {
  $stmt = $pdo->query($sql);
  fputcsv($out, ['id','created_at','start_name','dest_name','route_nodes','user_agent','referrer'], $sep);
  while ($r = $stmt->fetch(PDO::FETCH_ASSOC)) {
    fputcsv($out, [
      $r['id'], $r['created_at'], $r['start_name'], $r['dest_name'],
      $r['route_nodes'], $r['user_agent'], $r['referrer']
    ], $sep);
  }
} catch (Throwable $e) {
  // Falls DB-Fehler, einen Hinweis in CSV schreiben
  fputcsv($out, ['error','message'], $sep);
  fputcsv($out, ['DB_EXPORT_FAIL', $e->getMessage()], $sep);
}

fclose($out);
