const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const cors = require('cors');

// Modelos do MongoDB
const User = require('./models/User');
const Idea = require('./models/Idea');
const Message = require('./models/Message');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '5mb' })); // Aumenta o limite para avatares

// Conexão com o MongoDB
const mongoURI = 'mongodb://localhost:27017/plataforma-empreendedorismo';
mongoose.connect(mongoURI)
    .then(() => console.log('Conectado ao MongoDB com sucesso!'))
    .catch(err => console.error('Erro de conexão com o MongoDB:', err));

// Rota de registro de usuário
app.post('/api/register', async (req, res) => {
    try {
        const { fullName, email, password } = req.body;
        if (!fullName || !email || !password) {
            return res.status(400).json({ message: 'Todos os campos são obrigatórios.' });
        }
        const newUser = new User({ fullName, email, password });
        await newUser.save();
        res.status(201).json({ message: 'Usuário registrado com sucesso!', user: newUser });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: 'Este e-mail já está registrado.' });
        }
        res.status(500).json({ message: 'Erro ao registrar o usuário.', error });
    }
});

// Rota de login de usuário
app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        const user = await User.findOne({ email });
        if (!user) {
            return res.status(404).json({ message: 'Usuário não encontrado.' });
        }
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(401).json({ message: 'Credenciais inválidas.' });
        }
        const userResponse = {
            _id: user._id,
            fullName: user.fullName,
            email: user.email,
            role: user.role,
        };
        res.status(200).json({ message: 'Login bem-sucedido!', user: userResponse });
    } catch (error) {
        res.status(500).json({ message: 'Erro ao fazer login.', error });
    }
});

// Rotas de Ideias
app.post('/api/ideas', async (req, res) => {
    try {
        const newIdea = new Idea(req.body);
        await newIdea.save();
        res.status(201).json(newIdea);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

app.get('/api/ideas', async (req, res) => {
    const { q, category, sort } = req.query;
    let filter = { status: 'approved' };
    if (category && category !== 'Todos') filter.category = category;
    if (q) {
        filter.$or = [
            { title: new RegExp(q, 'i') },
            { desc: new RegExp(q, 'i') }
        ];
    }
    let ideas = await Idea.find(filter);
    if (sort === 'top') ideas = ideas.sort((a, b) => b.votes - a.votes);
    res.json(ideas);
});

app.post('/api/ideas/:id/vote', async (req, res) => {
    try {
        const idea = await Idea.findById(req.params.id);
        if (!idea) return res.status(404).json({ message: 'Ideia não encontrada.' });
        idea.votes += 1;
        await idea.save();
        res.json(idea);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

app.post('/api/ideas/:id/fav', async (req, res) => {
    try {
        const { userId } = req.body;
        const idea = await Idea.findById(req.params.id);
        if (!idea) return res.status(404).json({ message: 'Ideia não encontrada.' });
        const favIndex = idea.favorites.indexOf(userId);
        if (favIndex === -1) {
            idea.favorites.push(userId);
        } else {
            idea.favorites.splice(favIndex, 1);
        }
        await idea.save();
        res.json(idea);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

app.post('/api/ideas/:id/comment', async (req, res) => {
    try {
        const { userId, text } = req.body;
        const idea = await Idea.findById(req.params.id);
        if (!idea) return res.status(404).json({ message: 'Ideia não encontrada.' });
        idea.comments.push({ by: userId, text, ts: new Date() });
        await idea.save();
        res.json(idea);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Rotas de Usuários
app.get('/api/users', async (req, res) => {
    const q = req.query.q || '';
    const filter = q ? { fullName: new RegExp(q, 'i') } : {};
    const users = await User.find(filter, '-password');
    res.json(users);
});

app.get('/api/users/:id', async (req, res) => {
    const user = await User.findById(req.params.id, '-password');
    res.json(user);
});

app.put('/api/users/:id', async (req, res) => {
    try {
        const updatedUser = await User.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
        res.json(updatedUser);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

app.post('/api/users/:id/avatar', async (req, res) => {
    try {
        const user = await User.findById(req.params.id);
        user.avatarUrl = req.body.avatar;
        await user.save();
        res.json({ message: 'Avatar salvo com sucesso.' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

app.get('/api/users/:id/stats', async (req, res) => {
    const userId = req.params.id;
    const ideas = await Idea.countDocuments({ authorId: userId });
    const votes = await Idea.aggregate([
        { $match: { authorId: mongoose.Types.ObjectId(userId) } },
        { $group: { _id: null, totalVotes: { $sum: '$votes' } } }
    ]);
    const favorites = await Idea.countDocuments({ favorites: userId });
    const messages = await Message.countDocuments({ to: userId });

    res.json({
        ideas,
        votes: votes[0]?.totalVotes || 0,
        favorites,
        messages
    });
});

// Rotas de Chat
app.post('/api/chat', async (req, res) => {
    try {
        // Lógica para salvar a mensagem no banco de dados (por exemplo, em uma coleção `global_chat`)
        const GlobalChatMessage = mongoose.model('GlobalChat', new mongoose.Schema({
            by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
            text: String,
            ts: Date
        }));
        await GlobalChatMessage.create({ by: req.body.userId, text: req.body.text, ts: new Date() });
        res.status(201).json({ message: 'Mensagem enviada.' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

app.get('/api/chat', async (req, res) => {
    try {
        const GlobalChatMessage = mongoose.model('GlobalChat', new mongoose.Schema({ by: String, text: String, ts: Date }));
        const chat = await GlobalChatMessage.find().sort({ ts: 1 }).limit(300);
        res.json(chat);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

app.post('/api/messages', async (req, res) => {
    try {
        await Message.create(req.body);
        res.status(201).json({ message: 'Mensagem privada enviada.' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

app.get('/api/messages/:from/:to', async (req, res) => {
    const { from, to } = req.params;
    const messages = await Message.find({
        $or: [
            { from: from, to: to },
            { from: to, to: from }
        ]
    }).sort({ createdAt: 1 });
    res.json(messages);
});

// Rota de Online (Heartbeat)
app.post('/api/online', async (req, res) => {
    try {
        const OnlineUser = mongoose.model('OnlineUser', new mongoose.Schema({
            userId: String,
            timestamp: Date
        }));
        await OnlineUser.updateOne({ userId: req.body.userId }, { timestamp: new Date() }, { upsert: true });
        // Lógica para limpar usuários offline...
        res.json({ status: 'ok' });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

app.get('/api/online', async (req, res) => {
    try {
        const OnlineUser = mongoose.model('OnlineUser', new mongoose.Schema({ userId: String, timestamp: Date }));
        const cutoff = new Date(Date.now() - 60 * 1000);
        const onlineUsers = await OnlineUser.find({ timestamp: { $gte: cutoff } });
        res.json(onlineUsers);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

app.listen(PORT, () => {
    console.log(`Servidor rodando na porta ${PORT}`);
});