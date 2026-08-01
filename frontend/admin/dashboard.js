// Admin Dashboard JavaScript
class AdminDashboard {
    constructor() {
        this.socket = null;
        this.currentUser = null;
        this.tickets = [];
        this.slaWarnings = [];
        this.slaBreached = [];
        this.currentPage = 1;
        this.totalPages = 1;
        this.filters = {
            status: '',
            urgency: '',
            category: '',
            assignedTeam: ''
        };
        this.currentTicketId = null;
        this.emails = [];
        
        this.init();
    }

    async init() {
        try {
            // Load data in parallel for faster loading
            const [emailsResult, ticketsResult, statsResult] = await Promise.allSettled([
                this.loadEmails(),
                this.loadTickets(),
                this.loadSystemStats()
            ]);

            // Handle results
            if (emailsResult.status === 'rejected') {
                console.error('Failed to load emails:', emailsResult.reason);
            }
            if (ticketsResult.status === 'rejected') {
                console.error('Failed to load tickets:', ticketsResult.reason);
            }
            if (statsResult.status === 'rejected') {
                console.error('Failed to load stats:', statsResult.reason);
            }

            // Initialize other components
            await this.checkAuth();
            this.initializeSocket();
            this.startPeriodicUpdates();

        } catch (error) {
            console.error('Error initializing dashboard:', error);
            this.showNotification('Error initializing dashboard', 'error');
        }
    }

    async checkAuth() {
        const token = localStorage.getItem('authToken');
        if (!token) {
            window.location.href = '/signin.html';
            return;
        }

        try {
            const response = await fetch('/api/auth/me', {
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            if (!response.ok) throw new Error('Authentication failed');

            const data = await response.json();
            this.currentUser = data.user;
            
            // Check if user is admin
            if (this.currentUser.role !== 'admin') {
                this.showNotification('Access denied. Admin role required.', 'error');
                window.location.href = '/user/dashboard.html';
                return;
            }
            
            // Update UI with user info
            document.getElementById('userName').textContent = `${this.currentUser.name} `;
            
        } catch (error) {
            console.error('Auth check error:', error);
            localStorage.removeItem('authToken');
            window.location.href = '/signin.html';
        }
    }

    initializeSocket() {
        this.socket = io();
        
        this.socket.on('connect', () => {
            console.log('Connected to server');
            // Join admin room
            this.socket.emit('join-admin-room');
        });

        this.socket.on('disconnect', () => {
            console.log('Disconnected from server');
        });

        // Listen for real-time updates
        this.socket.on('new-ticket', (data) => {
            this.showNotification(`New ticket created: ${data.ticketId}`, 'success');
            this.loadTickets();
            this.loadSystemStats();
        });

        this.socket.on('sla-warning', (data) => {
            this.showNotification(`SLA Warning: ${data.ticketId}`, 'warning');
            this.loadSLAAlerts();
        });

        this.socket.on('sla-breached', (data) => {
            this.showNotification(`SLA Breached: ${data.ticketId}`, 'error');
            this.loadSLAAlerts();
        });
    }

    async loadEmails() {
        try {
            const token = localStorage.getItem('authToken');
            console.log('Loading emails with token:', token ? 'Token exists' : 'No token');
            
            const response = await fetch('/api/emails', {
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            console.log('Emails API response status:', response.status);
            
            if (!response.ok) {
                const errorData = await response.json();
                console.error('Emails API error:', errorData);
                // If emails endpoint fails, show mock data
                this.renderMockEmails();
                return;
            }

            const data = await response.json();
            console.log('Emails API response data:', data);
            this.emails = data.emails || [];
            console.log('Emails loaded:', this.emails.length);
            this.renderEmails();

        } catch (error) {
            console.error('Error loading emails:', error);
            this.renderMockEmails();
        }
    }

    renderMockEmails() {
        // Mock emails for demonstration
        this.emails = [
            {
                id: '1',
                from: 'user@example.com',
                subject: 'Cannot access my account',
                preview: 'I have been trying to login but it keeps saying invalid credentials...',
                time: '2 minutes ago',
                processed: false
            },
            {
                id: '2', 
                from: 'staff@company.com',
                subject: 'Network connectivity issues',
                preview: 'The WiFi in the main office is not working properly...',
                time: '15 minutes ago',
                processed: true
            }
        ];
        this.renderEmails();
    }

    renderEmails() {
        const container = document.getElementById('emailList');
        console.log('Rendering emails, count:', this.emails.length);
        
        if (this.emails.length === 0) {
            container.innerHTML = '<p class="no-data">No emails found</p>';
            return;
        }

        const emailHTML = this.emails.map(email => `
            <div class="email-item ${email.processed ? 'processed' : 'unprocessed'}">
                <div class="email-header">
                    <span class="email-from">${email.from}</span>
                    <span class="email-time">${email.time}</span>
                </div>
                <div class="email-subject">${email.subject}</div>
                <div class="email-preview">${email.preview}</div>
                <div class="email-actions">
                    ${!email.processed ? 
                        `<button class="btn btn-sm btn-primary" onclick="adminDashboard.processEmail('${email.id}')">Process</button>` : 
                        `<span class="badge badge-success">Processed</span>`
                    }
                    <button class="btn btn-sm btn-secondary" onclick="adminDashboard.viewEmail('${email.id}')">View</button>
                </div>
            </div>
        `).join('');
        
        console.log('Email HTML generated, length:', emailHTML.length);
        container.innerHTML = emailHTML;
        console.log('Emails rendered to DOM');
    }

    async debugEmails() {
        console.log('=== DEBUG EMAILS ===');
        
        // Check token
        const token = localStorage.getItem('authToken');
        console.log('Token:', token ? 'EXISTS' : 'MISSING');
        
        // Check user
        const user = JSON.parse(localStorage.getItem('user') || '{}');
        console.log('User:', user);
        
        // Show debug info
        this.showNotification(`Debug: Token ${token ? 'EXISTS' : 'MISSING'}, User: ${user.email || 'MISSING'}`, 'info');
        
        // Try to load emails with detailed logging
        await this.loadEmails();
        
        // Show email count
        this.showNotification(`Emails loaded: ${this.emails.length}`, this.emails.length > 0 ? 'success' : 'warning');
    }

    async refreshEmails() {
        this.showNotification('Refreshing emails...', 'info');
        await this.loadEmails();
        this.showNotification('Emails refreshed', 'success');
    }

    async processEmail(emailId) {
        try {
            const token = localStorage.getItem('authToken');
            const response = await fetch(`/api/emails/${emailId}/process`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            if (response.ok) {
                this.showNotification('Email processed successfully', 'success');
                await this.loadEmails();
                await this.loadTickets();
            } else {
                this.showNotification('Failed to process email', 'error');
            }
        } catch (error) {
            console.error('Error processing email:', error);
            this.showNotification('Error processing email', 'error');
        }
    }

    viewEmail(emailId) {
        const email = this.emails.find(e => e.id === emailId);
        if (email) {
            // Show email details in modal
            const modalBody = document.getElementById('modalBody');
            modalBody.innerHTML = `
                <div class="email-details">
                    <div class="detail-row">
                        <strong>From:</strong> ${email.from}
                    </div>
                    <div class="detail-row">
                        <strong>Subject:</strong> ${email.subject}
                    </div>
                    <div class="detail-row">
                        <strong>Time:</strong> ${email.time}
                    </div>
                    <div class="detail-row">
                        <strong>Status:</strong> ${email.processed ? 'Processed' : 'Unprocessed'}
                    </div>
                    <div class="detail-row">
                        <strong>Preview:</strong>
                        <div class="email-body">${email.preview}</div>
                    </div>
                </div>
            `;
            
            document.getElementById('modalTicketId').textContent = `Email Details`;
            document.getElementById('ticketModal').style.display = 'block';
        }
    }

    async loadSystemHealth() {
        try {
            const token = localStorage.getItem('authToken');
            const response = await fetch('/api/system/status', {
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            if (!response.ok) throw new Error('Failed to load system health');

            const data = await response.json();
            
            // Update health status
            document.getElementById('imapStatus').textContent = 
                data.services.imap.isConnected ? 'Connected' : 'Disconnected';
            document.getElementById('smtpStatus').textContent = 
                data.services.smtp.isInitialized ? 'Ready' : 'Not Ready';
            document.getElementById('decisionEngineStatus').textContent = 
                data.decisionEngine.processedEmailsCount > 0 ? 'Active' : 'Idle';
            document.getElementById('databaseStatus').textContent = 
                data.system.status === 'healthy' ? 'Connected' : 'Error';

        } catch (error) {
            console.error('Error loading system health:', error);
        }
    }

    async loadSystemStats() {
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
            document.getElementById('totalTickets').textContent = stats.total;
            document.getElementById('openTickets').textContent = stats.open;
            document.getElementById('slaBreached').textContent = stats.slaBreached;
            document.getElementById('slaWarnings').textContent = stats.slaBreached; // Same for now

        } catch (error) {
            console.error('Error loading stats:', error);
        }
    }

    async loadSLAAlerts() {
        try {
            const token = localStorage.getItem('authToken');
            
            // Load warnings
            const warningsResponse = await fetch('/api/tickets/sla/warnings', {
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            if (warningsResponse.ok) {
                const warningsData = await warningsResponse.json();
                this.slaWarnings = warningsData.tickets;
                this.renderSLAWarnings();
            }

            // Load breached
            const breachedResponse = await fetch('/api/tickets/sla/breached', {
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            if (breachedResponse.ok) {
                const breachedData = await breachedResponse.json();
                this.slaBreached = breachedData.tickets;
                this.renderSLABreached();
            }

        } catch (error) {
            console.error('Error loading SLA alerts:', error);
        }
    }

    renderSLAWarnings() {
        const container = document.getElementById('slaWarningsList');
        
        if (this.slaWarnings.length === 0) {
            container.innerHTML = '<p class="no-data">No SLA warnings at this time</p>';
            return;
        }

        container.innerHTML = this.slaWarnings.map(ticket => `
            <div class="alert-item warning">
                <div class="alert-header">
                    <strong>${ticket.ticketId}</strong>
                    <span class="time-remaining">${ticket.timeToSLABreach}</span>
                </div>
                <div class="alert-details">
                    <p><strong>User:</strong> ${ticket.userEmail}</p>
                    <p><strong>Subject:</strong> ${ticket.emailSubject}</p>
                    <p><strong>Urgency:</strong> <span class="urgency-badge ${ticket.urgency.toLowerCase()}">${ticket.urgency}</span></p>
                    <p><strong>Assigned Team:</strong> ${ticket.assignedTeam || 'Not assigned'}</p>
                </div>
                <div class="alert-actions">
                    <button class="btn btn-sm btn-primary" onclick="adminDashboard.showTicketDetails('${ticket.ticketId}')">View</button>
                    <button class="btn btn-sm btn-warning" onclick="adminDashboard.assignTeam('${ticket.ticketId}')">Assign Team</button>
                </div>
            </div>
        `).join('');
    }

    renderSLABreached() {
        const container = document.getElementById('slaBreachedList');
        
        if (this.slaBreached.length === 0) {
            container.innerHTML = '<p class="no-data">No SLA breaches at this time</p>';
            return;
        }

        container.innerHTML = this.slaBreached.map(ticket => `
            <div class="alert-item breached">
                <div class="alert-header">
                    <strong>${ticket.ticketId}</strong>
                    <span class="breached-since">Breached ${new Date(ticket.slaDeadline).toLocaleString()}</span>
                </div>
                <div class="alert-details">
                    <p><strong>User:</strong> ${ticket.userEmail}</p>
                    <p><strong>Subject:</strong> ${ticket.emailSubject}</p>
                    <p><strong>Urgency:</strong> <span class="urgency-badge ${ticket.urgency.toLowerCase()}">${ticket.urgency}</span></p>
                    <p><strong>Assigned Team:</strong> ${ticket.assignedTeam || 'Not assigned'}</p>
                </div>
                <div class="alert-actions">
                    <button class="btn btn-sm btn-primary" onclick="adminDashboard.showTicketDetails('${ticket.ticketId}')">View</button>
                    <button class="btn btn-sm btn-warning" onclick="adminDashboard.assignTeam('${ticket.ticketId}')">Assign Team</button>
                    <button class="btn btn-sm btn-danger" onclick="adminDashboard.markNotified('${ticket.ticketId}')">Mark Notified</button>
                </div>
            </div>
        `).join('');
    }

    async loadTickets(page = 1) {
        try {
            const token = localStorage.getItem('authToken');
            
            // Build query parameters
            const params = new URLSearchParams({
                page: page,
                limit: 20
            });

            if (this.filters.status) params.append('status', this.filters.status);
            if (this.filters.urgency) params.append('urgency', this.filters.urgency);
            if (this.filters.category) params.append('category', this.filters.category);
            if (this.filters.assignedTeam) params.append('assignedTeam', this.filters.assignedTeam);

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

        } catch (error) {
            console.error('Error loading tickets:', error);
            this.showNotification('Failed to load tickets', 'error');
        }
    }

    renderTicketsTable() {
        const tbody = document.getElementById('ticketsTableBody');
        
        if (this.tickets.length === 0) {
            tbody.innerHTML = '<tr><td colspan="10" class="no-data">No tickets found</td></tr>';
            return;
        }

        tbody.innerHTML = this.tickets.map(ticket => `
            <tr class="ticket-row" data-ticket-id="${ticket.ticketId}">
                <td><strong>${ticket.ticketId}</strong></td>
                <td>${ticket.userEmail}</td>
                <td>
                    <div class="ticket-subject" onclick="adminDashboard.showTicketDetails('${ticket.ticketId}')">
                        ${ticket.emailSubject}
                    </div>
                </td>
                <td><span class="category-badge ${ticket.category ? ticket.category.toLowerCase() : 'other'}">${ticket.category || 'Other'}</span></td>
                <td><span class="urgency-badge ${ticket.urgency ? ticket.urgency.toLowerCase() : 'medium'}">${ticket.urgency || 'Medium'}</span></td>
                <td><span class="status-badge ${(ticket.status || 'open').toLowerCase().replace(' ', '-')}">${ticket.status || 'Open'}</span></td>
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
        buttons += `<button class="btn btn-sm btn-primary" onclick="adminDashboard.showTicketDetails('${ticket.ticketId}')">View</button>`;
        
        // Assign team button
        if (['Open', 'In Progress'].includes(ticket.status)) {
            buttons += ` <button class="btn btn-sm btn-warning" onclick="adminDashboard.assignTeam('${ticket.ticketId}')">Assign</button>`;
        }
        
        // Resolve button
        if (ticket.status === 'In Progress') {
            buttons += ` <button class="btn btn-sm btn-success" onclick="adminDashboard.resolveTicket('${ticket.ticketId}')">Resolve</button>`;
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
            html += `<button class="btn btn-secondary" onclick="adminDashboard.loadTickets(${this.currentPage - 1})">Previous</button>`;
        }
        
        // Page numbers
        for (let i = 1; i <= this.totalPages; i++) {
            const active = i === this.currentPage ? 'active' : '';
            html += `<button class="btn btn-secondary ${active}" onclick="adminDashboard.loadTickets(${i})">${i}</button>`;
        }
        
        // Next button
        if (this.currentPage < this.totalPages) {
            html += `<button class="btn btn-secondary" onclick="adminDashboard.loadTickets(${this.currentPage + 1})">Next</button>`;
        }
        
        html += '</div>';
        pagination.innerHTML = html;
    }

    async viewEmail(emailId) {
        console.log('🔍 viewEmail called with ID:', emailId);
        
        try {
            // Show loading state
            const modalBody = document.getElementById('modalBody');
            const modal = document.getElementById('ticketModal');
            const modalTitle = document.getElementById('modalTicketId');
            
            console.log('📋 Modal elements found:', {
                modalBody: !!modalBody,
                modal: !!modal,
                modalTitle: !!modalTitle
            });
            
            modalBody.innerHTML = '<div class="loading">Loading email content...</div>';
            modalTitle.textContent = `Email Details - ID: ${emailId}`;
            modal.style.display = 'block';
            
            console.log('✅ Modal shown, fetching email content...');

            // Fetch full email content from server
            const token = localStorage.getItem('authToken');
            console.log('🔑 Token exists:', !!token);
            
            const response = await fetch(`/api/emails/${emailId}`, {
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            console.log('📧 Email API response status:', response.status);

            if (!response.ok) {
                throw new Error(`Failed to fetch email content: ${response.status}`);
            }

            const emailData = await response.json();
            console.log('📧 Email data received:', {
                success: emailData.success,
                hasEmail: !!emailData.email,
                emailId: emailData.email?.id,
                subject: emailData.email?.subject
            });
            
            // Display full email content
            modalBody.innerHTML = `
                <div class="email-details">
                    <div class="detail-row">
                        <strong>From:</strong> ${emailData.email.from}
                    </div>
                    <div class="detail-row">
                        <strong>To:</strong> ${emailData.email.to || 'N/A'}
                    </div>
                    <div class="detail-row">
                        <strong>Subject:</strong> ${emailData.email.subject}
                    </div>
                    <div class="detail-row">
                        <strong>Date:</strong> ${emailData.email.date || emailData.email.time}
                    </div>
                    <div class="detail-row">
                        <strong>Status:</strong> ${emailData.email.processed ? 'Processed' : 'Unprocessed'}
                    </div>
                    <div class="detail-row">
                        <strong>Flags:</strong> ${emailData.email.flags ? emailData.email.flags.join(', ') : 'None'}
                    </div>
                    <div class="detail-row">
                        <strong>Email Body:</strong>
                        <div class="email-body-full">
                            ${this.formatEmailBody(emailData.email.body)}
                        </div>
                    </div>
                    <div class="email-actions-modal">
                        ${!emailData.email.processed ? 
                            `<button class="btn btn-primary" onclick="adminDashboard.processEmail('${emailId}')">Process Email</button>` : 
                            `<span class="badge badge-success">Already Processed</span>`
                        }
                        <button class="btn btn-secondary" onclick="adminDashboard.closeModal()">Close</button>
                    </div>
                </div>
            `;
            
            console.log('✅ Email content displayed in modal');

        } catch (error) {
            console.error('❌ Error viewing email:', error);
            const modalBody = document.getElementById('modalBody');
            modalBody.innerHTML = `
                <div class="error-message">
                    <p>Failed to load email content.</p>
                    <p class="error-details">${error.message}</p>
                    <button class="btn btn-secondary" onclick="adminDashboard.closeModal()">Close</button>
                </div>
            `;
        }
    }

    formatEmailBody(body) {
        if (!body) return 'No content available';
        
        // Clean up the email body for display
        let formattedBody = body;
        
        // Handle HTML emails with complex headers
        if (formattedBody.includes('<html>') || formattedBody.includes('<body>') || formattedBody.includes('Content-Type:')) {
            // Split headers from body
            const parts = formattedBody.split('\n\n');
            let bodyContent = '';
            let inBody = false;
            
            for (const part of parts) {
                if (inBody || part.includes('<html>') || part.includes('<body>') || part.includes('<!DOCTYPE')) {
                    bodyContent += part + '\n\n';
                    inBody = true;
                } else if (inBody && (part.includes('Content-Type:') || part.includes('Content-Transfer-Encoding:'))) {
                    // Skip content-type headers in body
                    continue;
                }
            }
            
            if (bodyContent) {
                formattedBody = bodyContent;
            }
            
            // For HTML emails, extract readable text
            formattedBody = formattedBody
                .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '') // Remove scripts
                .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')   // Remove styles
                .replace(/<head[^>]*>[\s\S]*?<\/head>/gi, '')     // Remove head
                .replace(/<[^>]*>/g, ' ')                         // Remove HTML tags
                .replace(/={3,}/g, '')                           // Remove email forwarding markers
                .replace(/On .* wrote:/g, '')                     // Remove email reply headers
                .replace(/\s+/g, ' ')                            // Normalize whitespace
                .trim();
        } else {
            // For plain text emails, preserve formatting
            formattedBody = formattedBody
                .replace(/</g, '&lt;')  // Escape HTML
                .replace(/>/g, '&gt;')
                .replace(/\n/g, '<br>') // Convert line breaks
                .replace(/  /g, ' &nbsp;'); // Preserve spaces
        }
        
        // Clean up common email artifacts
        formattedBody = formattedBody
            .replace(/-----BEGIN PGP MESSAGE-----[\s\S]*?-----END PGP MESSAGE-----/g, '[PGP Encrypted Message]')
            .replace(/Content-Type:.*?charset=.*?\n/g, '') // Remove content-type lines
            .replace(/Content-Transfer-Encoding:.*?\n/g, '') // Remove encoding lines
            .replace(/boundary=.*?\n/g, '') // Remove boundary lines
            .replace(/--.*?--/g, '') // Remove MIME boundaries
            .replace(/Received:.*?\n/g, '') // Remove received headers
            .replace(/Message-ID:.*?\n/g, '') // Remove message ID
            .replace(/Date:.*?\n/g, '') // Remove date lines
            .replace(/From:.*?\n/g, '') // Remove from lines
            .replace(/To:.*?\n/g, '') // Remove to lines
            .replace(/Subject:.*?\n/g, ''); // Remove subject lines
        
        // Truncate if too long
        if (formattedBody.length > 3000) {
            formattedBody = formattedBody.substring(0, 3000) + '...\n\n<p><em>(Content truncated for display - ' + body.length + ' total characters)</em></p>';
        }
        
        // If after cleaning we have empty content, provide a helpful message
        if (!formattedBody.trim()) {
            return 'This email contains complex HTML content or attachments that cannot be displayed in plain text. The original email has ' + body.length + ' characters of content including headers, HTML formatting, and possibly attachments.';
        }
        
        return formattedBody;
    }

    showTicketDetails(ticketId) {
        this.currentTicketId = ticketId;
        document.getElementById('assignModal').style.display = 'block';
    }

    async confirmAssignTeam() {
        const teamSelect = document.getElementById('teamSelect');
        const assignedTeam = teamSelect.value;

        if (!assignedTeam) {
            this.showNotification('Please select a team', 'error');
            return;
        }

        try {
            const token = localStorage.getItem('authToken');
            const response = await fetch(`/api/tickets/${this.currentTicketId}/assign`, {
                method: 'PUT',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ assignedTeam })
            });

            if (!response.ok) throw new Error('Failed to assign team');

            this.showNotification('Team assigned successfully', 'success');
            this.loadTickets();
            this.loadSLAAlerts();
            this.closeAssignModal();

        } catch (error) {
            console.error('Error assigning team:', error);
            this.showNotification('Failed to assign team', 'error');
        }
    }

    async resolveTicket(ticketId) {
        const resolutionNotes = prompt('Please enter resolution notes:');
        if (!resolutionNotes) return;

        try {
            const token = localStorage.getItem('authToken');
            const response = await fetch(`/api/tickets/${ticketId}/resolve`, {
                method: 'PUT',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ resolutionNotes })
            });

            if (!response.ok) throw new Error('Failed to resolve ticket');

            this.showNotification('Ticket resolved successfully', 'success');
            this.loadTickets();
            this.loadSystemStats();
            this.closeModal();

        } catch (error) {
            console.error('Error resolving ticket:', error);
            this.showNotification('Failed to resolve ticket', 'error');
        }
    }

    async markNotified(ticketId) {
        try {
            const token = localStorage.getItem('authToken');
            const response = await fetch(`/api/tickets/${ticketId}/sla/notify`, {
                method: 'PUT',
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            if (!response.ok) throw new Error('Failed to mark as notified');

            this.showNotification('Marked as notified', 'success');
            this.loadSLAAlerts();

        } catch (error) {
            console.error('Error marking as notified:', error);
            this.showNotification('Failed to mark as notified', 'error');
        }
    }

    startSLATimers() {
        const timers = document.querySelectorAll('.sla-timer');
        
        timers.forEach(timer => {
            const deadline = new Date(timer.dataset.deadline);
            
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
        // Update system health every 30 seconds
        setInterval(() => {
            this.loadSystemHealth();
        }, 30000);

        // Update stats every 30 seconds
        setInterval(() => {
            this.loadSystemStats();
        }, 30000);

        // Update SLA alerts every minute
        setInterval(() => {
            this.loadSLAAlerts();
        }, 60000);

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

    closeAssignModal() {
        document.getElementById('assignModal').style.display = 'none';
        document.getElementById('teamSelect').value = '';
        this.currentTicketId = null;
    }

    logout() {
        if (confirm('Are you sure you want to logout?')) {
            localStorage.removeItem('authToken');
            localStorage.removeItem('user');
            window.location.href = '/signin.html';
        }
    }
}

// Global functions for onclick handlers
let adminDashboard;

function filterTickets() {
    adminDashboard.filters.status = document.getElementById('statusFilter').value;
    adminDashboard.filters.urgency = document.getElementById('urgencyFilter').value;
    adminDashboard.filters.category = document.getElementById('categoryFilter').value;
    adminDashboard.filters.assignedTeam = document.getElementById('assignedTeamFilter').value;
    adminDashboard.loadTickets(1);
}

function showTab(tabName) {
    // Hide all tabs
    document.querySelectorAll('.tab-content').forEach(tab => {
        tab.classList.remove('active');
    });
    
    // Remove active class from all buttons
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    
    // Show selected tab
    document.getElementById(tabName + 'Tab').classList.add('active');
    
    // Add active class to clicked button
    event.target.classList.add('active');
}

function closeModal() {
    adminDashboard.closeModal();
}

function closeAssignModal() {
    adminDashboard.closeAssignModal();
}

function logout() {
    adminDashboard.logout();
}

// Initialize dashboard when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    adminDashboard = new AdminDashboard();
    
    // Set up form submission
    document.getElementById('assignForm').addEventListener('submit', (e) => {
        e.preventDefault();
        adminDashboard.confirmAssignTeam();
    });
});

// Close modal when clicking outside
window.onclick = function(event) {
    const ticketModal = document.getElementById('ticketModal');
    const assignModal = document.getElementById('assignModal');
    
    if (event.target === ticketModal) {
        ticketModal.style.display = 'none';
    }
    if (event.target === assignModal) {
        assignModal.style.display = 'none';
    }
}
