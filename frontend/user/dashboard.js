// User Dashboard JavaScript

class UserDashboard {

    constructor() {

        this.socket = null;

        this.currentUser = null;

        this.tickets = [];

        this.currentPage = 1;

        this.totalPages = 1;

        this.filters = {

            status: '',

            urgency: ''

        };

        

        this.init();

    }



    async init() {

        try {

            // Check authentication

            await this.checkAuth();

            

            // Initialize Socket.IO

            this.initializeSocket();

            

            // Load initial data

            await this.loadUserStats();

            await this.loadTickets();

            

            // Set up periodic updates

            this.startPeriodicUpdates();

            

        } catch (error) {

            console.error('Dashboard initialization error:', error);

            this.showNotification('Failed to initialize dashboard', 'error');

        }

    }



    async checkAuth() {

        const token = localStorage.getItem('authToken');

        if (!token) {

            window.location.href = '../signin.html';

            return;

        }



        try {

            const response = await fetch('/api/auth/me', {

                headers: {

                    'Authorization': `Bearer ${token}`

                }

            });



            if (!response.ok) {

                throw new Error('Authentication failed');

            }



            const data = await response.json();

            this.currentUser = data.user;

            

            // Update UI with user info

            document.getElementById('userName').textContent = this.currentUser.name;

            

        } catch (error) {

            console.error('Auth check error:', error);

            localStorage.removeItem('authToken');

            window.location.href = '../signin.html';

        }

    }



    initializeSocket() {

        this.socket = io();

        

        this.socket.on('connect', () => {

            console.log('Connected to server');

            // Join user-specific room

            this.socket.emit('join-user-room', this.currentUser.email);

        });



        this.socket.on('disconnect', () => {

            console.log('Disconnected from server');

        });



        // Listen for real-time updates

        this.socket.on('ticket-created', (data) => {

            this.showNotification(`New ticket created: ${data.ticketId}`, 'success');

            this.loadTickets();

            this.loadUserStats();

        });



        this.socket.on('ticket-updated', (data) => {

            this.showNotification(`Ticket ${data.ticketId} updated`, 'info');

            this.loadTickets();

            this.loadUserStats();

        });

    }



    async loadUserStats() {

        try {

            const token = localStorage.getItem('authToken');

            const response = await fetch('/api/tickets/stats', {

                headers: {

                    'Authorization': `Bearer ${token}`

                }

            });



            if (!response.ok) throw new Error('Failed to load stats');



            const data = await response.json();

            const stats = data.stats;



            // Update stats display

            document.getElementById('openTickets').textContent = stats.open;

            document.getElementById('inProgressTickets').textContent = stats.inProgress;

            document.getElementById('resolvedTickets').textContent = stats.resolved;

            document.getElementById('slaWarnings').textContent = stats.slaBreached;



        } catch (error) {

            console.error('Error loading stats:', error);

        }

    }



    async loadTickets(page = 1) {

        try {

            const token = localStorage.getItem('authToken');

            

            // Build query parameters

            const params = new URLSearchParams({

                page: page,

                limit: 10

            });



            if (this.filters.status) params.append('status', this.filters.status);

            if (this.filters.urgency) params.append('urgency', this.filters.urgency);



            const response = await fetch(`/api/tickets?${params}`, {

                headers: {

                    'Authorization': `Bearer ${token}`

                }

            });



            if (!response.ok) throw new Error('Failed to load tickets');



            const data = await response.json();

            this.tickets = data.tickets;

            this.currentPage = data.pagination.page;

            this.totalPages = data.pagination.pages;



            this.renderTicketsTable();

            this.renderPagination();

            // Start SLA timers
            this.startSLATimers();



        } catch (error) {

            console.error('Error loading tickets:', error);

            this.showNotification('Failed to load tickets', 'error');

        }

    }



    renderTicketsTable() {

        const tbody = document.getElementById('ticketsTableBody');

        

        if (this.tickets.length === 0) {

            tbody.innerHTML = '<tr><td colspan="9" class="no-data">No tickets found</td></tr>';

            return;

        }



        tbody.innerHTML = this.tickets.map(ticket => `

            <tr class="ticket-row" data-ticket-id="${ticket.ticketId}">

                <td><strong>${ticket.ticketId}</strong></td>

                <td>

                    <div class="ticket-subject" onclick="dashboard.showTicketDetails('${ticket.ticketId}')">

                        ${ticket.emailSubject}

                    </div>

                </td>

                <td><span class="category-badge ${ticket.category.toLowerCase()}">${ticket.category}</span></td>

                <td><span class="urgency-badge ${ticket.urgency.toLowerCase()}">${ticket.urgency}</span></td>

                <td><span class="status-badge ${ticket.status.toLowerCase().replace(' ', '-')}">${ticket.status}</span></td>

                <td>${ticket.assignedTeam || 'Not assigned'}</td>

                <td>${new Date(ticket.slaDeadline).toLocaleString()}</td>

                <td>
                    ${['Closed', 'Resolved'].includes(ticket.status) 
                        ? '<span class="text-muted">N/A</span>' 
                        : `<div class="sla-timer ${ticket.slaStatus}" data-deadline="${ticket.slaDeadline}">
                            ${ticket.timeToSLABreach}
                          </div>`
                    }
                </td>

                <td>

                    <div class="action-buttons">

                        ${this.getActionButtons(ticket)}

                    </div>

                </td>

            </tr>

        `).join('');



        // Start SLA timers

        this.startSLATimers();

    }



    getActionButtons(ticket) {

        let buttons = '';

        

        // View details button

        buttons += `<button class="btn btn-sm btn-primary" onclick="dashboard.showTicketDetails('${ticket.ticketId}')">View</button>`;

        

        // Acknowledge resolution button

        if (ticket.status === 'Resolved' && !ticket.userAcknowledged) {

            buttons += ` <button class="btn btn-sm btn-success" onclick="dashboard.acknowledgeResolution('${ticket.ticketId}')">Acknowledge</button>`;

        }

        

        // Reopen button

        if (ticket.status === 'Resolved' && ticket.userAcknowledged === false) {

            buttons += ` <button class="btn btn-sm btn-warning" onclick="dashboard.reopenTicket('${ticket.ticketId}')">Reopen</button>`;

        }

        

        return buttons;

    }



    renderPagination() {

        const pagination = document.getElementById('pagination');

        

        if (this.totalPages <= 1) {

            pagination.innerHTML = '';

            return;

        }



        let html = '<div class="pagination-controls">';

        

        // Previous button

        if (this.currentPage > 1) {

            html += `<button class="btn btn-secondary" onclick="dashboard.loadTickets(${this.currentPage - 1})">Previous</button>`;

        }

        

        // Page numbers

        for (let i = 1; i <= this.totalPages; i++) {

            const active = i === this.currentPage ? 'active' : '';

            html += `<button class="btn btn-secondary ${active}" onclick="dashboard.loadTickets(${i})">${i}</button>`;

        }

        

        // Next button

        if (this.currentPage < this.totalPages) {

            html += `<button class="btn btn-secondary" onclick="dashboard.loadTickets(${this.currentPage + 1})">Next</button>`;

        }

        

        html += '</div>';

        pagination.innerHTML = html;

    }



    async showTicketDetails(ticketId) {

        try {

            const token = localStorage.getItem('authToken');

            const response = await fetch(`/api/tickets/${ticketId}`, {

                headers: {

                    'Authorization': `Bearer ${token}`

                }

            });



            if (!response.ok) throw new Error('Failed to load ticket details');



            const data = await response.json();

            const ticket = data.ticket;



            const modalBody = document.getElementById('modalBody');

            modalBody.innerHTML = `

                <div class="ticket-details">

                    <div class="detail-row">

                        <strong>Ticket ID:</strong> ${ticket.ticketId}

                    </div>

                    <div class="detail-row">

                        <strong>Subject:</strong> ${ticket.emailSubject}

                    </div>

                    <div class="detail-row">

                        <strong>Category:</strong> <span class="category-badge ${ticket.category.toLowerCase()}">${ticket.category}</span>

                    </div>

                    <div class="detail-row">

                        <strong>Urgency:</strong> <span class="urgency-badge ${ticket.urgency.toLowerCase()}">${ticket.urgency}</span>

                    </div>

                    <div class="detail-row">

                        <strong>Status:</strong> <span class="status-badge ${ticket.status.toLowerCase().replace(' ', '-')}">${ticket.status}</span>

                    </div>

                    <div class="detail-row">

                        <strong>Assigned Team:</strong> ${ticket.assignedTeam || 'Not assigned'}

                    </div>

                    <div class="detail-row">

                        <strong>SLA Deadline:</strong> ${new Date(ticket.slaDeadline).toLocaleString()}

                    </div>

                    <div class="detail-row">

                        <strong>Time Remaining:</strong> <span class="sla-timer ${ticket.slaStatus}">${ticket.timeToSLABreach}</span>

                    </div>

                    <div class="detail-row">

                        <strong>Created:</strong> ${new Date(ticket.createdAt).toLocaleString()}

                    </div>

                    ${ticket.resolutionNotes ? `

                        <div class="detail-row">

                            <strong>Resolution Notes:</strong>

                            <div class="resolution-notes">${ticket.resolutionNotes}</div>

                        </div>

                    ` : ''}

                    ${ticket.resolvedAt ? `

                        <div class="detail-row">

                            <strong>Resolved At:</strong> ${new Date(ticket.resolvedAt).toLocaleString()}

                        </div>

                    ` : ''}

                    <div class="detail-row">

                        <strong>Email Body:</strong>

                        <div class="email-body">${ticket.emailBody}</div>

                    </div>

                </div>

            `;



            document.getElementById('modalTicketId').textContent = `Ticket ${ticket.ticketId}`;

            document.getElementById('ticketModal').style.display = 'block';



        } catch (error) {

            console.error('Error loading ticket details:', error);

            this.showNotification('Failed to load ticket details', 'error');

        }

    }



    async acknowledgeResolution(ticketId) {

        if (!confirm('Are you sure you want to acknowledge this resolution? This will close the ticket.')) {

            return;

        }



        try {

            const token = localStorage.getItem('authToken');

            const response = await fetch(`/api/tickets/${ticketId}/acknowledge`, {

                method: 'PUT',

                headers: {

                    'Authorization': `Bearer ${token}`,

                    'Content-Type': 'application/json'

                }

            });



            if (!response.ok) throw new Error('Failed to acknowledge resolution');



            this.showNotification('Resolution acknowledged and ticket closed', 'success');

            this.loadTickets();

            this.loadUserStats();

            this.closeModal();



        } catch (error) {

            console.error('Error acknowledging resolution:', error);

            this.showNotification('Failed to acknowledge resolution', 'error');

        }

    }



    async reopenTicket(ticketId) {

        const reason = prompt('Please provide a reason for reopening this ticket:');

        if (!reason) return;



        try {

            const token = localStorage.getItem('authToken');

            const response = await fetch(`/api/tickets/${ticketId}/reopen`, {

                method: 'PUT',

                headers: {

                    'Authorization': `Bearer ${token}`,

                    'Content-Type': 'application/json'

                },

                body: JSON.stringify({ reopenReason: reason })

            });



            if (!response.ok) throw new Error('Failed to reopen ticket');



            this.showNotification('Ticket reopened successfully', 'success');

            this.loadTickets();

            this.loadUserStats();

            this.closeModal();



        } catch (error) {

            console.error('Error reopening ticket:', error);

            this.showNotification('Failed to reopen ticket', 'error');

        }

    }



    startSLATimers() {

        console.log('🕐 Starting SLA timers for user dashboard...');
        const timers = document.querySelectorAll('.sla-timer');
        console.log(`🕐 Found ${timers.length} SLA timers`);

        

        timers.forEach(timer => {

            const deadline = new Date(timer.dataset.deadline);
            console.log(`🕐 Timer for deadline: ${deadline.toLocaleString()}`);

            

            const updateTimer = () => {

                const now = new Date();

                const diff = deadline - now;

                

                if (diff <= 0) {

                    timer.textContent = 'Breached';

                    timer.className = 'sla-timer breached';

                    return;

                }

                

                const hours = Math.floor(diff / (1000 * 60 * 60));

                const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

                

                timer.textContent = `${hours}h ${minutes}m`;

                

                // Update status class

                if (diff < 2 * 60 * 60 * 1000) { // Less than 2 hours

                    timer.className = 'sla-timer warning';

                } else {

                    timer.className = 'sla-timer normal';

                }

            };

            

            updateTimer();
            // Update every 30 seconds for better synchronization
            setInterval(updateTimer, 30000);

        });

    }



    startPeriodicUpdates() {

        // Update stats every 30 seconds

        setInterval(() => {

            this.loadUserStats();

        }, 30000);



        // Refresh tickets every 2 minutes

        setInterval(() => {

            this.loadTickets(this.currentPage);

        }, 120000);

    }



    showNotification(message, type = 'info') {

        const container = document.getElementById('notificationContainer');

        const notification = document.createElement('div');

        notification.className = `notification ${type}`;

        notification.textContent = message;

        

        container.appendChild(notification);

        

        // Auto-remove after 5 seconds

        setTimeout(() => {

            notification.remove();

        }, 5000);

    }



    closeModal() {

        document.getElementById('ticketModal').style.display = 'none';

    }



    logout() {

        if (confirm('Are you sure you want to logout?')) {

            localStorage.removeItem('authToken');

            localStorage.removeItem('user');

            window.location.href = '../signin.html';

        }

    }

}



// Global functions for onclick handlers

let dashboard;



function filterTickets() {

    dashboard.filters.status = document.getElementById('statusFilter').value;

    dashboard.filters.urgency = document.getElementById('urgencyFilter').value;

    dashboard.loadTickets(1);

}



function closeModal() {

    dashboard.closeModal();

}



function logout() {

    dashboard.logout();

}



// Initialize dashboard when DOM is loaded

document.addEventListener('DOMContentLoaded', () => {

    dashboard = new UserDashboard();

});



// Close modal when clicking outside

window.onclick = function(event) {

    const modal = document.getElementById('ticketModal');

    if (event.target === modal) {

        modal.style.display = 'none';

    }

}

