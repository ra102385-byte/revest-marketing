-- Usuário padrão para o primeiro acesso: admin / 123456 (senha guardada com hash scrypt).
-- Se já existir um usuário "admin", a senha dele volta a ser 123456 (apenas nesta migração).
-- Depois de entrar, crie o seu usuário em "Usuários" e troque/remova o admin.
INSERT INTO "users" ("name", "username", "password_hash")
VALUES ('Administrador', 'admin', 'scrypt$64de4d1448a741a545f825e1bafef9f1$70603ac07c10ce5e7649e47e2d0016c12821a42aed35003c061960da6c02e1dd9f59b1c599c1497728e387c3c069fee59322fb58846c3fc2732ae995fa3befba')
ON CONFLICT ("username") DO UPDATE SET "password_hash" = EXCLUDED."password_hash";
