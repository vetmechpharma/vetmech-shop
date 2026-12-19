import { useEffect as useVisitEffect } from "react";
import { useLocation as useVisitLocation } from "react-router-dom";
import { api as visitApi } from "@/lib/api";
import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import ScrollToTop from "@/components/ScrollToTop";
import { Toaster } from "sonner";

import { AuthProvider } from "@/context/AuthContext";
import { CartProvider } from "@/context/CartContext";
import { AdminAuthProvider } from "@/context/AdminAuthContext";

import PublicLayout from "@/components/public/PublicLayout";
import Calculators, { petTools } from "@/pages/corporate/Calculators";
import Home from "@/pages/corporate/Home";
import Portfolio from "@/pages/corporate/Portfolio";
import ProductProfile from "@/pages/corporate/ProductProfile";
import CorporateScience from "@/pages/corporate/Science";
import ShopLayout from "@/components/corporate/ShopLayout";
import Products from "@/pages/Products";
import ProductDetail from "@/pages/ProductDetail";
import CategoryPage from "@/pages/CategoryPage";
import Cart from "@/pages/Cart";
import Checkout from "@/pages/Checkout";
import OrderConfirmation from "@/pages/OrderConfirmation";
import Account from "@/pages/Account";
import CmsPage from "@/pages/CmsPage";
import QuickOrder from "@/pages/QuickOrder";
import About from "@/pages/corporate/About";
import { NewsList, NewsArticle } from "@/pages/News";
import Gallery from "@/pages/Gallery";
import Careers from "@/pages/Careers";
import Contact from "@/pages/corporate/Contact";

import AdminLogin from "@/pages/admin/AdminLogin";
import AdminLayout from "@/components/admin/AdminLayout";
import AdminDashboard from "@/pages/admin/AdminDashboard";
import AdminProducts from "@/pages/admin/AdminProducts";
import AdminSchemes from "@/pages/admin/AdminSchemes";
import AdminOrders from "@/pages/admin/AdminOrders";
import AdminCustomers from "@/pages/admin/AdminCustomers";
import AdminCustomer360 from "@/pages/admin/AdminCustomer360";
import AdminLedger from "@/pages/admin/AdminLedger";
import AdminPendingItems from "@/pages/admin/AdminPendingItems";
import AdminUsers from "@/pages/admin/AdminUsers";
import { AdminCategories, AdminBrands, AdminUnits, AdminNews, AdminGallery, AdminCareers } from "@/pages/admin/SimpleCrud";
import { CompanySettings, WhatsAppSettings, SmtpSettings, SeoSettings, HomepageSettings, WebsiteSettings, MenuSettings, EmailTemplates } from "@/pages/admin/AdminSettings";
import { AdminEnquiries, AdminApplications, AdminNotifications, AdminAuditLogs, AdminReports, AdminPages, AdminReviews } from "@/pages/admin/AdminMisc";
import BackupSettings from "@/pages/admin/BackupSettings";
import AdminPricingSettings from "@/pages/admin/AdminPricingSettings";
import AdminTransports from "@/pages/admin/AdminTransports";
import AdminPricingManager from "@/pages/admin/AdminPricingManager";
import AdminSeoAudit from "@/pages/admin/AdminSeoAudit";
import AdminCustomerReports from "@/pages/admin/AdminCustomerReports";
import AdminDispatchList from "@/pages/admin/AdminDispatchList";
import AdminMessageTemplates from "@/pages/admin/AdminMessageTemplates";
import Register from "@/pages/Register";
import QuotationDashboard from "@/pages/admin/quotations/QuotationDashboard";
import QuotationList from "@/pages/admin/quotations/QuotationList";
import QuotationForm from "@/pages/admin/quotations/QuotationForm";
import QuotationDetail from "@/pages/admin/quotations/QuotationDetail";
import QuotationSettings from "@/pages/admin/quotations/QuotationSettings";

import SupportDashboard from "@/pages/admin/support/SupportDashboard";
import Tickets from "@/pages/admin/support/Tickets";
import CrmCustomers from "@/pages/admin/support/CrmCustomers";
import CreateTicket from "@/pages/admin/support/CreateTicket";
import SupportCalendar from "@/pages/admin/support/SupportCalendar";
import SupportReports from "@/pages/admin/support/SupportReports";
import TicketSettings from "@/pages/admin/support/TicketSettings";

function App() {
  return (
    <div className="App">
      <Toaster position="top-center" richColors closeButton />
      <BrowserRouter>
        <ScrollToTop />
        <ShopVisit />
        <AdminAuthProvider>
          <AuthProvider>
            <CartProvider>
              <Routes>
                {/* Public site */}
                <Route element={<PublicLayout />}>
                  <Route path="/" element={<Home />} />
                  <Route path="/products" element={<Portfolio />} />
                  <Route path="/products/:slug" element={<ProductProfile />} />
                  <Route path="/categories/:slug" element={<Portfolio />} />
                  <Route path="/about" element={<About />} />
                  <Route path="/quality" element={<CorporateScience kind="quality" />} />
                  <Route path="/infrastructure" element={<CorporateScience kind="infrastructure" />} />
                  <Route path="/calculators" element={<Calculators />} />
                  {Object.keys(petTools).map(tool => <Route key={tool} path={`/calculators/pet/${tool}`} element={<Calculators key={tool} tool={tool}/>} />)}
                  <Route path="/research" element={<CorporateScience />} />
                  <Route path="/privacy" element={<CmsPage slug="privacy" />} />
                  <Route path="/terms" element={<CmsPage slug="terms" />} />
                  <Route path="/news" element={<NewsList />} />
                  <Route path="/news/:slug" element={<NewsArticle />} />
                  <Route path="/gallery" element={<Gallery />} />
                  <Route path="/careers" element={<Careers />} />
                  <Route path="/contact" element={<Contact />} />
                  <Route path="*" element={<div className="corp-container corp-section"><h1>Page not found.</h1><p>The page may have moved. <a href="/">Return to VETMECH</a></p></div>} />
                </Route>

                <Route element={<ShopLayout />}>
                  <Route path="/shop" element={<Products />} />
                  <Route path="/shop/products/:slug" element={<ProductDetail />} />
                  <Route path="/shop/categories/:slug" element={<CategoryPage />} />
                  <Route path="/shop/quick-order" element={<QuickOrder />} />
                  <Route path="/cart" element={<Cart />} />
                  <Route path="/checkout" element={<Checkout />} />
                  <Route path="/order-confirmed/:id" element={<OrderConfirmation />} />
                  <Route path="/account" element={<Account />} />
                  <Route path="/register" element={<Register />} />
                </Route>
                <Route path="/quick-order" element={<Navigate to="/shop/quick-order" replace />} />

                {/* Admin */}
                <Route path="/admin/login" element={<AdminLogin />} />
                <Route path="/admin" element={<AdminLayout />}>
                  <Route index element={<AdminDashboard />} />
                  <Route path="products" element={<AdminProducts />} />
                  <Route path="categories" element={<AdminCategories />} />
                  <Route path="brands" element={<AdminBrands />} />
                  <Route path="units" element={<AdminUnits />} />
                  <Route path="schemes" element={<AdminSchemes />} />
                  <Route path="orders" element={<AdminOrders />} />
                  <Route path="customers" element={<AdminCustomers />} />
                  <Route path="customers/:customerId/360" element={<AdminCustomer360 />} />
                  <Route path="ledger" element={<AdminLedger />} />
                  <Route path="pending-items" element={<AdminPendingItems />} />
                  <Route path="customers/reports" element={<AdminCustomerReports />} />
                  <Route path="pages" element={<AdminPages />} />
                  <Route path="news" element={<AdminNews />} />
                  <Route path="reviews" element={<AdminReviews />} />
                  <Route path="menu" element={<MenuSettings />} />
                  <Route path="email-templates" element={<EmailTemplates />} />
                  <Route path="gallery" element={<AdminGallery />} />
                  <Route path="careers" element={<AdminCareers />} />
                  <Route path="applications" element={<AdminApplications />} />
                  <Route path="enquiries" element={<AdminEnquiries />} />
                  <Route path="notifications" element={<AdminNotifications />} />
                  <Route path="whatsapp" element={<WhatsAppSettings />} />
                  <Route path="smtp" element={<SmtpSettings />} />
                  <Route path="seo" element={<SeoSettings />} />
                  <Route path="seo-audit" element={<AdminSeoAudit />} />
                  <Route path="settings" element={<CompanySettings />} />
                  <Route path="settings/homepage" element={<HomepageSettings />} />
                  <Route path="settings/website" element={<WebsiteSettings />} />
                  <Route path="backup" element={<BackupSettings />} />
                  <Route path="reports" element={<AdminReports />} />
                  <Route path="users" element={<AdminUsers />} />
                  <Route path="audit" element={<AdminAuditLogs />} />

                  {/* Quotations */}
                  <Route path="quotations" element={<QuotationDashboard />} />
                  <Route path="quotations/list" element={<QuotationList />} />
                  <Route path="quotations/new" element={<QuotationForm />} />
                  <Route path="quotations/settings" element={<QuotationSettings />} />
                  <Route path="pricing-settings" element={<AdminPricingSettings />} />
                  <Route path="transports" element={<AdminTransports />} />
                  <Route path="dispatch-list" element={<AdminDispatchList />} />
                  <Route path="message-templates" element={<AdminMessageTemplates />} />
                  <Route path="pricing-manager" element={<AdminPricingManager />} />
                  <Route path="quotations/:id" element={<QuotationDetail />} />
                  <Route path="quotations/:id/edit" element={<QuotationForm />} />

                  {/* Customer Support / Ticketing */}
                  <Route path="support" element={<SupportDashboard />} />
                  <Route path="support/customers" element={<CrmCustomers />} />
                  <Route path="support/tickets" element={<Tickets />} />
                  <Route path="support/my-tasks" element={<Tickets mine />} />
                  <Route path="support/calendar" element={<SupportCalendar />} />
                  <Route path="support/create-ticket" element={<CreateTicket />} />
                  <Route path="support/reports" element={<SupportReports />} />
                  <Route path="support/settings" element={<TicketSettings />} />
                </Route>
              </Routes>
            </CartProvider>
          </AuthProvider>
        </AdminAuthProvider>
      </BrowserRouter>
    </div>
  );
}

export default App;

let lastVisit = "";
function ShopVisit() {
  const {pathname, search} = useVisitLocation();
  useVisitEffect(() => {
    if (pathname.startsWith("/admin") || navigator.doNotTrack === "1" || navigator.globalPrivacyControl || process.env.REACT_APP_DEMO_MODE === "true") return;
    try { if (localStorage.getItem("vm_no_analytics")) return; } catch { return; }
    const period = new Date(Date.now()+19800000).toISOString().slice(0,7);
    const params = new URLSearchParams(search);
    const tag = params.get("utm_source") === "whatsapp" ? params.get("utm_campaign") || "" : "";
    const campaign = /^[a-zA-Z0-9_-]{1,60}$/.test(tag) ? tag : "";
    if (lastVisit === period && !campaign) return;
    lastVisit = period;
    visitApi.post("/shop/visit", {campaign}).catch(() => { lastVisit = ""; });
  }, [pathname, search]);
  return null;
}
