<?php
header('Content-Type: application/json; charset=utf-8');
require __DIR__ . '/db.php';

error_reporting(E_ALL);
ini_set('display_errors', 0); // HTML-Warnings vermeiden

$raw = file_get_contents('php://input');
$data = json_decode($raw, true);

// Pflichtfelder prüfen
$req = ['start_name','dest_name','route_nodes'];
foreach ($req as $k) {
    if (!isset($data[$k])) {
        http_response_code(400);
        echo json_encode(['ok'=>false,'error'=>"MISSING_$k"]);
        exit;
    }
}

$userAgent = substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 255);
$referrer  = substr($_SERVER['HTTP_REFERER'] ?? '', 0, 255);
$ip        = $_SERVER['REMOTE_ADDR'] ?? '';
$salt      = 'change_this_random_salt_please';
$ip_hash   = $ip ? hash('sha256', $ip . $salt) : null;

try {
    $sql = "INSERT INTO zugriffe
            (start_name, dest_name, route_nodes, user_agent, ip_hash, referrer)
            VALUES (?,?,?,?,?,?)";
    $stmt = $pdo->prepare($sql);
    $stmt->execute([
        $data['start_name'],
        $data['dest_name'],
        (int)$data['route_nodes'],
        $userAgent ?: null,
        $ip_hash,
        $referrer ?: null
    ]);

    echo json_encode(['ok'=>true, 'id'=>$pdo->lastInsertId()]);
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['ok'=>false,'error'=>'DB_INSERT_FAIL','msg'=>$e->getMessage()]);
}
