const express = require('express');
const cors = require('cors');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const { open } = require('sqlite');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname)));

let db;

async function initDB() {
    db = await open({
        filename: './database.sqlite',
        driver: sqlite3.Database
    });
    
    await db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            pseudo TEXT PRIMARY KEY,
            code TEXT NOT NULL,
            amis TEXT DEFAULT '[]',
            photo TEXT,
            notifications TEXT DEFAULT '[]'
        );
        
        CREATE TABLE IF NOT EXISTS messages (
            id TEXT PRIMARY KEY,
            auteur TEXT,
            texte TEXT,
            vocal TEXT,
            vocalDur INTEGER,
            date TEXT,
            type TEXT,
            dest TEXT,
            exp INTEGER,
            likes TEXT DEFAULT '[]'
        );
        
        CREATE TABLE IF NOT EXISTS publications (
            id TEXT PRIMARY KEY,
            auteur TEXT,
            texte TEXT,
            img TEXT,
            date TEXT,
            likes TEXT DEFAULT '[]',
            comments TEXT DEFAULT '[]'
        );
        
        CREATE TABLE IF NOT EXISTS groupes (
            id TEXT PRIMARY KEY,
            nom TEXT,
            photo TEXT,
            membres TEXT,
            created TEXT
        );
        
        CREATE TABLE IF NOT EXISTS videos (
            id TEXT PRIMARY KEY,
            auteur TEXT,
            title TEXT,
            desc TEXT,
            date TEXT,
            likes TEXT DEFAULT '[]',
            dislikes TEXT DEFAULT '[]',
            comments TEXT DEFAULT '[]',
            data TEXT
        );
    `);
    
    console.log('✅ Base SQLite initialisée');
}

// ============ ROUTES API ============

// Authentification
app.post('/api/login', async (req, res) => {
    const { pseudo, code } = req.body;
    try {
        let user = await db.get('SELECT * FROM users WHERE pseudo = ?', pseudo);
        if (!user) {
            await db.run('INSERT INTO users (pseudo, code, amis, photo) VALUES (?, ?, ?, ?)', 
                pseudo, code, '[]', null);
            user = { pseudo, code, amis: '[]', photo: null };
        } else if (user.code !== code) {
            return res.status(401).json({ error: 'Code incorrect' });
        }
        res.json({ success: true, user: { pseudo: user.pseudo, amis: JSON.parse(user.amis || '[]'), photo: user.photo } });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Récupérer tous les messages publics
app.get('/api/messages/public/null', async (req, res) => {
    try {
        const messages = await db.all('SELECT * FROM messages WHERE type = "public" ORDER BY date ASC');
        res.json(messages.map(m => ({ ...m, likes: JSON.parse(m.likes || '[]') })));
    } catch (err) {
        console.error('Erreur messages publics:', err);
        res.status(500).json({ error: err.message });
    }
});

// Récupérer les messages par type et destinataire
app.get('/api/messages/:type/:dest', async (req, res) => {
    const { type, dest } = req.params;
    try {
        let query = 'SELECT * FROM messages WHERE type = ?';
        let params = [type];
        
        if (type !== 'public' && dest !== 'null') {
            query += ' AND dest = ?';
            params.push(dest);
        }
        
        query += ' ORDER BY date ASC';
        
        const messages = await db.all(query, params);
        res.json(messages.map(m => ({ ...m, likes: JSON.parse(m.likes || '[]') })));
    } catch (err) {
        console.error('Erreur messages:', err);
        res.status(500).json({ error: err.message });
    }
});

// Envoyer un message
app.post('/api/messages', async (req, res) => {
    const { auteur, texte, type, dest, exp, vocal, vocalDur } = req.body;
    const id = Date.now() + '_' + Math.random().toString(36).substr(2, 6);
    const date = new Date().toISOString();
    
    console.log('📨 Nouveau message:', { auteur, texte, type, dest });
    
    try {
        await db.run(
            `INSERT INTO messages (id, auteur, texte, type, dest, exp, vocal, vocalDur, date, likes) 
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            id, auteur, texte, type, dest || null, exp || null, vocal || null, vocalDur || null, date, '[]'
        );
        console.log('✅ Message sauvegardé:', id);
        res.json({ id, success: true });
    } catch (err) {
        console.error('❌ Erreur insertion:', err);
        res.status(500).json({ error: err.message });
    }
});

// Récupérer tous les utilisateurs
app.get('/api/users', async (req, res) => {
    try {
        const users = await db.all('SELECT pseudo, photo, amis FROM users');
        res.json(users.map(u => ({ ...u, amis: JSON.parse(u.amis || '[]') })));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Récupérer un utilisateur spécifique
app.get('/api/users/:pseudo', async (req, res) => {
    try {
        const user = await db.get('SELECT pseudo, photo, amis FROM users WHERE pseudo = ?', req.params.pseudo);
        if (user) {
            user.amis = JSON.parse(user.amis || '[]');
        }
        res.json(user);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Mettre à jour un utilisateur
app.put('/api/users/:pseudo', async (req, res) => {
    const { amis, photo, notifications } = req.body;
    try {
        if (amis !== undefined) {
            await db.run('UPDATE users SET amis = ? WHERE pseudo = ?', JSON.stringify(amis), req.params.pseudo);
        }
        if (photo !== undefined) {
            await db.run('UPDATE users SET photo = ? WHERE pseudo = ?', photo, req.params.pseudo);
        }
        if (notifications !== undefined) {
            await db.run('UPDATE users SET notifications = ? WHERE pseudo = ?', JSON.stringify(notifications), req.params.pseudo);
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Publications
app.get('/api/publications', async (req, res) => {
    try {
        const pubs = await db.all('SELECT * FROM publications ORDER BY date DESC');
        res.json(pubs.map(p => ({ ...p, likes: JSON.parse(p.likes || '[]'), comments: JSON.parse(p.comments || '[]') })));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/publications', async (req, res) => {
    const { auteur, texte, img } = req.body;
    const id = 'p_' + Date.now();
    try {
        await db.run(
            'INSERT INTO publications (id, auteur, texte, img, date, likes, comments) VALUES (?, ?, ?, ?, ?, ?, ?)',
            id, auteur, texte || '', img || null, new Date().toISOString(), '[]', '[]'
        );
        res.json({ id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/publications/:id/like', async (req, res) => {
    const { userId } = req.body;
    try {
        const pub = await db.get('SELECT likes FROM publications WHERE id = ?', req.params.id);
        if (!pub) return res.status(404).json({ error: 'Publication non trouvée' });
        
        let likes = JSON.parse(pub.likes || '[]');
        if (likes.includes(userId)) {
            likes = likes.filter(l => l !== userId);
        } else {
            likes.push(userId);
        }
        await db.run('UPDATE publications SET likes = ? WHERE id = ?', JSON.stringify(likes), req.params.id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/publications/:id', async (req, res) => {
    try {
        await db.run('DELETE FROM publications WHERE id = ?', req.params.id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Groupes
app.get('/api/groupes', async (req, res) => {
    try {
        const groupes = await db.all('SELECT * FROM groupes');
        res.json(groupes.map(g => ({ ...g, membres: JSON.parse(g.membres || '[]') })));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/groupes', async (req, res) => {
    const { nom, photo, membres } = req.body;
    const id = 'g_' + Date.now();
    try {
        await db.run(
            'INSERT INTO groupes (id, nom, photo, membres, created) VALUES (?, ?, ?, ?, ?)',
            id, nom, photo || null, JSON.stringify(membres), new Date().toISOString()
        );
        res.json({ id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Vidéos
app.post('/api/videos', async (req, res) => {
    const { id, auteur, title, desc, data } = req.body;
    try {
        await db.run(
            'INSERT INTO videos (id, auteur, title, desc, date, likes, dislikes, comments, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            id, auteur, title || '', desc || '', new Date().toISOString(), '[]', '[]', '[]', data || null
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/videos', async (req, res) => {
    try {
        const videos = await db.all('SELECT id, auteur, title, desc, date, likes, dislikes, comments FROM videos ORDER BY date DESC');
        res.json(videos.map(v => ({ ...v, likes: JSON.parse(v.likes || '[]'), dislikes: JSON.parse(v.dislikes || '[]'), comments: JSON.parse(v.comments || '[]') })));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/videos/:id/data', async (req, res) => {
    try {
        const video = await db.get('SELECT data FROM videos WHERE id = ?', req.params.id);
        res.json({ data: video?.data || null });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/videos/:id/like', async (req, res) => {
    const { userId } = req.body;
    try {
        const video = await db.get('SELECT likes, dislikes FROM videos WHERE id = ?', req.params.id);
        if (!video) return res.status(404).json({ error: 'Vidéo non trouvée' });
        
        let likes = JSON.parse(video.likes || '[]');
        let dislikes = JSON.parse(video.dislikes || '[]');
        
        if (likes.includes(userId)) {
            likes = likes.filter(l => l !== userId);
        } else {
            likes.push(userId);
            dislikes = dislikes.filter(d => d !== userId);
        }
        await db.run('UPDATE videos SET likes = ?, dislikes = ? WHERE id = ?', JSON.stringify(likes), JSON.stringify(dislikes), req.params.id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/videos/:id', async (req, res) => {
    try {
        await db.run('DELETE FROM videos WHERE id = ?', req.params.id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Notifications
app.get('/api/notifications/:pseudo', async (req, res) => {
    try {
        const user = await db.get('SELECT notifications FROM users WHERE pseudo = ?', req.params.pseudo);
        res.json(JSON.parse(user?.notifications || '[]'));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/notifications/:pseudo', async (req, res) => {
    try {
        const user = await db.get('SELECT notifications FROM users WHERE pseudo = ?', req.params.pseudo);
        let notifs = JSON.parse(user?.notifications || '[]');
        notifs.unshift(req.body);
        if (notifs.length > 50) notifs.pop();
        await db.run('UPDATE users SET notifications = ? WHERE pseudo = ?', JSON.stringify(notifs), req.params.pseudo);
        res.json(notifs);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/notifications/:pseudo', async (req, res) => {
    try {
        await db.run('UPDATE users SET notifications = ? WHERE pseudo = ?', JSON.stringify(req.body), req.params.pseudo);
        res.json(req.body);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Route principale
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API non trouvée' });
    }
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Démarrage
initDB().then(() => {
    app.listen(PORT, () => {
        console.log(`✅ Serveur démarré sur http://localhost:${PORT}`);
        console.log(`✅ Base de données SQLite: database.sqlite`);
    });
}).catch(err => {
    console.error('❌ Erreur base de données:', err);
    process.exit(1);
});
