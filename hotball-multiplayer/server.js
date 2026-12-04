const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: "*" }
});

app.use(express.static(path.join(__dirname, 'public')));

// Keep track of active multiplayer rooms
const rooms = {};

const TRIVIA_BANK = [
    { id: 1, prompt: "Name a player who won the UEFA Champions League (UCL)", answers: ["Cristiano Ronaldo", "Lionel Messi", "Karim Benzema", "Luka Modric", "Andres Iniesta", "Xavi", "Gareth Bale", "Thomas Muller", "Robert Lewandowski", "Ronaldinho", "Zinedine Zidane", "Kaka", "Paolo Maldini", "Steven Gerrard", "Frank Lampard", "Didier Drogba", "Wayne Rooney", "Thierry Henry", "Neymar", "Luis Suarez"] },
    { id: 2, prompt: "Name a player who won the FIFA World Cup", answers: ["Lionel Messi", "Pele", "Diego Maradona", "Zinedine Zidane", "Ronaldo Nazario", "Ronaldinho", "Kylian Mbappe", "Antoine Griezmann", "Paul Pogba", "Andrea Pirlo", "Gianluigi Buffon", "Fabio Cannavaro", "Philipp Lahm", "Bastian Schweinsteiger", "Manuel Neuer", "Andres Iniesta", "Xavi", "Iker Casillas", "David Villa", "Cafu", "Garrincha"] },
    { id: 3, prompt: "Name a player who played for Real Madrid", answers: ["Cristiano Ronaldo", "Zinedine Zidane", "Ronaldo Nazario", "Karim Benzema", "Luka Modric", "Gareth Bale", "Toni Kroos", "Sergio Ramos", "Iker Casillas", "Luis Figo", "David Beckham", "Roberto Carlos", "Raul", "Hugo Sanchez", "Alfredo Di Stefano", "Ferland Mendy", "Vinicius Jr", "Jude Bellingham", "Rodrygo", "Thibaut Courtois"] }
];

function startRoomTimer(roomCode) {
    const room = rooms[roomCode];
    if (!room) return;

    if (room.timerInterval) clearInterval(room.timerInterval);
    room.timer = 12;

    room.timerInterval = setInterval(() => {
        room.timer--;
        io.to(roomCode).emit('timer_tick', { timer: room.timer });

        if (room.timer <= 0) {
            clearInterval(room.timerInterval);
            // Current player exploded
            const activePlayer = room.players[room.activeIndex];
            if (activePlayer) {
                activePlayer.lives--;
                io.to(roomCode).emit('player_exploded', { name: activePlayer.name, lives: activePlayer.lives });
               
                // Check for game over or next turn
                const alive = room.players.filter(p => p.lives > 0);
                if (alive.length <= 1) {
                    io.to(roomCode).emit('game_over', { players: room.players });
                } else {
                    advanceTurn(roomCode);
                }
            }
        }
    }, 1000);
}

function advanceTurn(roomCode) {
    const room = rooms[roomCode];
    if (!room) return;
   
    let nextIndex = room.activeIndex;
    for (let i = 1; i <= room.players.length; i++) {
        let check = (room.activeIndex + i) % room.players.length;
        if (room.players[check].lives > 0) {
            nextIndex = check;
            break;
        }
    }
    room.activeIndex = nextIndex;
    io.to(roomCode).emit('turn_update', {
        activePlayer: room.players[room.activeIndex].id,
        players: room.players
    });
    startRoomTimer(roomCode);
}

io.on('connection', (socket) => {
    // Create Room
    socket.on('create_room', ({ playerName }) => {
        const roomCode = Math.random().toString(36).substring(2, 7).toUpperCase();
        rooms[roomCode] = {
            code: roomCode,
            players: [{ id: socket.id, name: playerName, lives: 3, score: 0 }],
            usedAnswers: [],
            activeIndex: 0,
            currentPrompt: TRIVIA_BANK[Math.floor(Math.random() * TRIVIA_BANK.length)],
            timer: 12
        };
        socket.join(roomCode);
        socket.emit('room_joined', { roomCode, players: rooms[roomCode].players, prompt: rooms[roomCode].currentPrompt });
    });

    // Join Room
    socket.on('join_room', ({ roomCode, playerName }) => {
        const room = rooms[roomCode.toUpperCase()];
        if (room) {
            room.players.push({ id: socket.id, name: playerName, lives: 3, score: 0 });
            socket.join(roomCode.toUpperCase());
            io.to(roomCode.toUpperCase()).emit('room_updated', { players: room.players });
            socket.emit('room_joined', { roomCode: room.code, players: room.players, prompt: room.currentPrompt });
        } else {
            socket.emit('error_msg', 'Room not found.');
        }
    });

    // Handle Submissions
    socket.on('submit_answer', ({ roomCode, answer }) => {
        const room = rooms[roomCode];
        if (!room) return;
       
        const activePlayer = room.players[room.activeIndex];
        if (socket.id !== activePlayer.id) return;

        // Game logic matches local rules...
        const normAns = answer.toLowerCase().trim();
        if (room.currentPrompt.answers.map(a => a.toLowerCase()).includes(normAns) && !room.usedAnswers.includes(normAns)) {
            room.usedAnswers.push(normAns);
            activePlayer.score += 10;
            io.to(roomCode).emit('correct_answer', { answer, score: activePlayer.score, player: activePlayer.id });
            advanceTurn(roomCode);
        } else {
            socket.emit('wrong_answer');
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server live on port ${PORT}`));