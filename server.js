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
// Forcer HTTPS pour le microphone
app.enable('trust proxy');
app.use((req, res, next) => {
    if (req.headers['x-forwarded-proto'] === 'http' && process.env.NODE_ENV === 'production') {
        return res.redirect('https://' + req.headers.host + req.url);
    }
    next();
});

// Base de données SQLite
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

// Messages
app.get('/api/messages/:type/:dest', async (req, res) => {
    const { type, dest } = req.params;
    const now = Date.now();
    try {
        let query = 'SELECT * FROM messages WHERE type = ?';
        let params = [type];
        if (type !== 'public') {
            query += ' AND dest = ?';
            params.push(dest);
        }
        query += ' AND (exp IS NULL OR exp > ?) ORDER BY date ASC';
        params.push(now);
        
        const messages = await db.all(query, params);
        res.json(messages.map(m => ({ ...m, likes: JSON.parse(m.likes || '[]') })));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/messages', async (req, res) => {
    const { id, auteur, texte, type, dest, exp, vocal, vocalDur } = req.body;
    const messageId = id || Date.now() + '_' + Math.random();
    try {
        await db.run(
            'INSERT INTO messages (id, auteur, texte, type, dest, exp, vocal, vocalDur, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            messageId, auteur, texte, type, dest, exp, vocal, vocalDur, new Date().toISOString()
        );
        res.json({ id: messageId });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Utilisateurs
app.get('/api/users', async (req, res) => {
    try {
        const users = await db.all('SELECT pseudo, photo, amis FROM users');
        res.json(users.map(u => ({ ...u, amis: JSON.parse(u.amis || '[]') })));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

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

app.put('/api/users/:pseudo', async (req, res) => {
    const { amis, photo, notifications } = req.body;
    try {
        const updates = [];
        const values = [];
        if (amis !== undefined) {
            updates.push('amis = ?');
            values.push(JSON.stringify(amis));
        }
        if (photo !== undefined) {
            updates.push('photo = ?');
            values.push(photo);
        }
        if (notifications !== undefined) {
            updates.push('notifications = ?');
            values.push(JSON.stringify(notifications));
        }
        values.push(req.params.pseudo);
        
        await db.run(`UPDATE users SET ${updates.join(', ')} WHERE pseudo = ?`, values);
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
    const { auteur, texte, img, likes, comments } = req.body;
    const id = 'p_' + Date.now();
    try {
        await db.run(
            'INSERT INTO publications (id, auteur, texte, img, date, likes, comments) VALUES (?, ?, ?, ?, ?, ?, ?)',
            id, auteur, texte, img, new Date().toISOString(), JSON.stringify(likes || []), JSON.stringify(comments || [])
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

app.post('/api/publications/:id/comment', async (req, res) => {
    try {
        const pub = await db.get('SELECT comments FROM publications WHERE id = ?', req.params.id);
        let comments = JSON.parse(pub.comments || '[]');
        comments.push(req.body);
        await db.run('UPDATE publications SET comments = ? WHERE id = ?', JSON.stringify(comments), req.params.id);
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
    const { nom, photo, membres, created } = req.body;
    const id = 'g_' + Date.now();
    try {
        await db.run(
            'INSERT INTO groupes (id, nom, photo, membres, created) VALUES (?, ?, ?, ?, ?)',
            id, nom, photo, JSON.stringify(membres), created || new Date().toISOString()
        );
        res.json({ id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Vidéos
app.post('/api/videos', async (req, res) => {
    const { id, auteur, title, desc, date, likes, dislikes, comments, data } = req.body;
    try {
        await db.run(
            'INSERT INTO videos (id, auteur, title, desc, date, likes, dislikes, comments, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            id, auteur, title, desc, date, JSON.stringify(likes || []), JSON.stringify(dislikes || []), JSON.stringify(comments || []), data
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
        if (!video || !video.data) return res.status(404).json({ error: 'Vidéo non trouvée' });
        res.json({ data: video.data });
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

app.put('/api/videos/:id/dislike', async (req, res) => {
    const { userId } = req.body;
    try {
        const video = await db.get('SELECT likes, dislikes FROM videos WHERE id = ?', req.params.id);
        if (!video) return res.status(404).json({ error: 'Vidéo non trouvée' });
        
        let likes = JSON.parse(video.likes || '[]');
        let dislikes = JSON.parse(video.dislikes || '[]');
        
        if (dislikes.includes(userId)) {
            dislikes = dislikes.filter(d => d !== userId);
        } else {
            dislikes.push(userId);
            likes = likes.filter(l => l !== userId);
        }
        await db.run('UPDATE videos SET likes = ?, dislikes = ? WHERE id = ?', JSON.stringify(likes), JSON.stringify(dislikes), req.params.id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/videos/:id/comment', async (req, res) => {
    try {
        const video = await db.get('SELECT comments FROM videos WHERE id = ?', req.params.id);
        let comments = JSON.parse(video.comments || '[]');
        comments.push(req.body);
        await db.run('UPDATE videos SET comments = ? WHERE id = ?', JSON.stringify(comments), req.params.id);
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

// ============ ROUTES PRINCIPALES ============

// Route racine
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Route pour index.html
app.get('/index.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Pour toutes les autres routes (SPA)
app.get('*', (req, res) => {
    // Ne pas interférer avec les routes API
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
});
